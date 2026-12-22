-- 037: admin login by ID (phase 6g). Every admin (Super Admin, Institution Admin) gets a short, immutable login ID:
--   Institution Admin  A + the institution's 3-digit number (from its code, DMC-001 → 001) + 2-digit serial → A00101
--   Super Admin        S + 2-digit serial                                                                   → S01
-- The app signs in with the account's Auth email looked up by ID (service role only, never anon/authenticated, so an
-- ID can never be turned into an email by a client). Admins without a real email get a hidden synthetic Auth email.
-- Failed attempts are throttled per ID and per (hashed) IP before Supabase Auth is called.
-- Not "run alone": no enum change.

-- ───────────────────────── login_id ─────────────────────────
alter table profiles add column if not exists login_id text;
alter table profiles add constraint profiles_login_id_format check (login_id is null or login_id ~ '^(A[0-9]{5}|S[0-9]{2})$');
create unique index if not exists profiles_login_id_key on profiles (login_id);

-- Serial per scope ('S' or 'A:<institution id>'). Only the definer functions below touch it.
create table admin_id_counters (scope text primary key, last int not null check (last between 0 and 99));
alter table admin_id_counters enable row level security;
revoke all on admin_id_counters from public, anon, authenticated;

-- Next serial for a scope: one row-locked upsert, so admins created at the same time never share an ID.
create or replace function _next_admin_serial(p_scope text) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into admin_id_counters (scope, last) values (p_scope, 1)
  on conflict (scope) do update set last = admin_id_counters.last + 1
  returning last into v;
  return v;
exception when check_violation then
  raise exception 'admin_id_full' using errcode = '22023';
end $$;
revoke all on function _next_admin_serial(text) from public, anon, authenticated;

-- Super Admin: the ID is set when the profile row is written (any path: link_super_admin, seed script).
create or replace function _assign_super_login_id() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'super_admin' and new.login_id is null then
    new.login_id := 'S' || lpad(_next_admin_serial('S')::text, 2, '0');
  end if;
  return new;
end $$;
create trigger assign_super_login_id before insert on profiles for each row execute function _assign_super_login_id();

-- Institution Admin: the institution is known once the institution_admins row exists (link_institution_admin writes
-- the profile first, then this row, in one transaction).
create or replace function _assign_institution_login_id() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_num text;
begin
  if exists (select 1 from profiles where id = new.user_id and login_id is null and role = 'institution_admin') then
    select substring(code from '-([0-9]{3})$') into v_num from institutions where id = new.institution_id;
    update profiles set login_id = 'A' || v_num || lpad(_next_admin_serial('A:' || new.institution_id)::text, 2, '0')
     where id = new.user_id;
  end if;
  return new;
end $$;
create trigger assign_institution_login_id after insert on institution_admins for each row execute function _assign_institution_login_id();

-- Immutable once set (clients have no UPDATE grant on profiles anyway; this also binds the owner and definer code).
create or replace function _login_id_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if old.login_id is not null and new.login_id is distinct from old.login_id then
    raise exception 'login_id is immutable' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger login_id_guard before update of login_id on profiles for each row execute function _login_id_guard();

-- ───────────────────────── backfill (deterministic order) ─────────────────────────
with s as (select id, row_number() over (order by created_at, id) n from profiles where role = 'super_admin' and login_id is null)
update profiles p set login_id = 'S' || lpad(s.n::text, 2, '0') from s where p.id = s.id;
insert into admin_id_counters (scope, last)
  select 'S', count(*) from profiles where role = 'super_admin' having count(*) > 0
  on conflict (scope) do update set last = excluded.last;

with a as (select p.id, ia.institution_id, substring(i.code from '-([0-9]{3})$') num,
                  row_number() over (partition by ia.institution_id order by p.created_at, p.id) n
             from profiles p join institution_admins ia on ia.user_id = p.id join institutions i on i.id = ia.institution_id
            where p.role = 'institution_admin' and p.login_id is null)
update profiles p set login_id = 'A' || a.num || lpad(a.n::text, 2, '0') from a where p.id = a.id;
insert into admin_id_counters (scope, last)
  select 'A:' || ia.institution_id, count(*) from institution_admins ia join profiles p on p.id = ia.user_id
   where p.role = 'institution_admin' group by ia.institution_id
  on conflict (scope) do update set last = excluded.last;

-- ───────────────────────── login throttle ─────────────────────────
-- One row per failed attempt, keyed by a hash of the typed ID/email ('id') and by the hashed client IP ('ip'; the app
-- hashes the IP with a server-only salt, raw IPs are never stored). Rows older than 24 hours are removed on every record.
create table login_attempts (
  id bigint generated always as identity primary key,
  key_kind text not null check (key_kind in ('id', 'ip')),
  key_hash text not null check (length(key_hash) between 16 and 128),
  at timestamptz not null default now()
);
create index login_attempts_key_idx on login_attempts (key_kind, key_hash, at);
create index login_attempts_at_idx on login_attempts (at);
alter table login_attempts enable row level security;
revoke all on login_attempts from public, anon, authenticated;

-- The typed login, normalized: email → lower case; ID → upper case without spaces.
create or replace function _login_key(p_login text) returns text language sql immutable set search_path = public as $$
  select case when position('@' in coalesce(p_login, '')) > 0 then lower(trim(p_login))
              else upper(regexp_replace(coalesce(p_login, ''), '\s', '', 'g')) end
$$;

-- Before sign-in (service role only): is this ID / IP blocked, and which Auth email belongs to the ID? The email is
-- returned only for an active admin; unknown IDs, inactive admins and anything else get null, and the app answers all
-- of them with the same message. Limits: 5 failures per ID, 20 per IP, within 15 minutes.
create or replace function login_prepare(p_login text, p_ip_hash text)
returns table (allowed boolean, email text)
language plpgsql stable security definer set search_path = public, auth as $$
declare
  v_key text := _login_key(p_login);
  v_hash text := encode(sha256(convert_to(_login_key(p_login), 'UTF8')), 'hex');
  v_since timestamptz := now() - interval '15 minutes';
begin
  if (select count(*) from login_attempts where key_kind = 'id' and key_hash = v_hash and at > v_since) >= 5
     or (p_ip_hash is not null and (select count(*) from login_attempts where key_kind = 'ip' and key_hash = p_ip_hash and at > v_since) >= 20) then
    return query select false, null::text;
    return;
  end if;
  return query
    select true, (select u.email::text from profiles p join auth.users u on u.id = p.id
                   where p.is_active and p.role in ('super_admin', 'institution_admin')
                     and case when position('@' in v_key) > 0 then lower(u.email::text) = v_key else p.login_id = v_key end
                   limit 1);
end $$;

-- After sign-in (service role only): a failure adds one row per key; a success clears that ID's failures (the IP's stay).
create or replace function login_record(p_login text, p_ip_hash text, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_hash text := encode(sha256(convert_to(_login_key(p_login), 'UTF8')), 'hex');
begin
  delete from login_attempts where at < now() - interval '24 hours';
  if p_ok then
    delete from login_attempts where key_kind = 'id' and key_hash = v_hash;
  else
    insert into login_attempts (key_kind, key_hash) values ('id', v_hash);
    if p_ip_hash is not null then insert into login_attempts (key_kind, key_hash) values ('ip', p_ip_hash); end if;
  end if;
end $$;

revoke all on function _login_key(text), login_prepare(text, text), login_record(text, text, boolean) from public, anon, authenticated;
revoke all on function _assign_super_login_id(), _assign_institution_login_id(), _login_id_guard() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function login_prepare(text, text), login_record(text, text, boolean), _login_key(text) to service_role;
  end if;
end $$;

-- ───────────────────────── Admin management: ID in the list, search by ID ─────────────────────────
create or replace function admin_list(p_tab text default 'all', p_q text default null, p_limit int default 50, p_offset int default 0)
returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare
  v_q text := nullif(trim(coalesce(p_q, '')), '');
  v_like text;
  v_rows jsonb; v_counts jsonb;
begin
  perform _require_super_admin();
  if coalesce(p_tab, 'all') not in ('all', 'institution', 'super', 'inactive') then raise exception 'invalid_tab'; end if;
  v_like := '%' || replace(replace(replace(coalesce(v_q, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  with a as materialized (
    select p.id, p.login_id, p.full_name, p.role, p.is_active, p.password_set_at, p.avatar_thumb_path, p.status_reason,
           u.email::text as email, u.last_sign_in_at, ia.institution_id, i.code as institution_code, i.name as institution_name,
           i.name_bn as institution_name_bn
      from profiles p
      left join auth.users u on u.id = p.id
      left join institution_admins ia on ia.user_id = p.id
      left join institutions i on i.id = ia.institution_id
     where p.role in ('super_admin', 'institution_admin')
       and (v_q is null or p.full_name ilike v_like or u.email::text ilike v_like or p.login_id ilike v_like)),
  t as (select * from a where case coalesce(p_tab, 'all')
                                when 'institution' then role = 'institution_admin' and is_active
                                when 'super' then role = 'super_admin' and is_active
                                when 'inactive' then not is_active
                                else true end),
  pg as (select t.*, count(*) over () as total from t
          order by t.role desc, t.institution_code nulls first, t.full_name, t.id
          limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0))
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'login_id', login_id, 'full_name', full_name, 'role', role, 'email', email,
           'institution_id', institution_id, 'institution_code', institution_code, 'institution_name', institution_name,
           'institution_name_bn', institution_name_bn, 'avatar_thumb_path', avatar_thumb_path,
           'status', case when not is_active then 'inactive' when password_set_at is null then 'invited' else 'active' end,
           'status_reason', status_reason, 'last_sign_in_at', last_sign_in_at, 'total', total)
           order by role desc, institution_code nulls first, full_name, id), '[]')
    into v_rows from pg;
  select jsonb_build_object('all', count(*), 'institution', count(*) filter (where role = 'institution_admin' and is_active),
           'super', count(*) filter (where role = 'super_admin' and is_active), 'inactive', count(*) filter (where not is_active))
    into v_counts from profiles p where p.role in ('super_admin', 'institution_admin');
  return jsonb_build_object('rows', v_rows, 'counts', v_counts);
end $$;

-- ───────────────────────── rollback (schema only; run by hand if ever needed; roll the app back first) ─────────────────────────
-- drop function if exists login_record(text, text, boolean);
-- drop function if exists login_prepare(text, text);
-- drop function if exists _login_key(text);
-- drop table if exists login_attempts;
-- then run admin_list from 031_superadmin_pages.sql again
-- drop trigger if exists login_id_guard on profiles;               drop function if exists _login_id_guard();
-- drop trigger if exists assign_institution_login_id on institution_admins; drop function if exists _assign_institution_login_id();
-- drop trigger if exists assign_super_login_id on profiles;       drop function if exists _assign_super_login_id();
-- drop function if exists _next_admin_serial(text);
-- drop table if exists admin_id_counters;
-- alter table profiles drop constraint if exists profiles_login_id_format;
-- drop index if exists profiles_login_id_key;
-- alter table profiles drop column if exists login_id;
