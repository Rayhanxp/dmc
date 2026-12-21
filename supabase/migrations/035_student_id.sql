-- 035: Student ID (phase 6e; plan: docs/plans/phase-6e-student-id.md).
--
-- 1. Student ID = IIYYSSSS (8 digits, text), shown II-YY-SSSS:
--      II   = the institution's number: institutions.id_no, the 3-digit part of its code (DMC-001 → 01). 1–99, unique,
--             set on insert by trigger, never changes (like the code). A code whose number is 000, ≥ 100 or already used
--             is refused (institution_number_unavailable).
--      YY   = year of the admission date (admitted_on is already the Asia/Dhaka day), 2000–2099.
--      SSSS = serial per (institution, YY) from student_no_counters, one upsert per admission: the row lock makes two
--             simultaneous admissions take turns, so they get different numbers. Gaps are allowed. > 9999 is refused
--             (student_no_exhausted).
--    Every insert path (single admission, existing-student admission, CSV import, scripts) gets its ID from one BEFORE
--    INSERT trigger. Globally unique by construction and by a unique index; never editable (trigger).
-- 2. student_code becomes the optional "old number" (nullable, still unique per institution, still searchable).
--    Existing students are backfilled here: per institution × admission year, in admission order (admitted_on,
--    created_at, id); their old codes are kept. The import no longer invents IMP-0001 codes.
-- 3. New optional fields: father_name, mother_name, student_phone (BD 01XXXXXXXXX). guardian_name, section and roll stay
--    in the table (old data, receipt snapshots, function parameters) but the app no longer asks for them.
-- 4. Lists, search, exports, receipts, statement, dashboard and the bulk screens also return student_no; search matches
--    the ID and both phones by digits (≥ 4). The Super Admin list never returns a phone. Sorting is class → name → id.
--
-- Runs as one file (no enum change). If an existing institution's number is out of range or shared, this migration stops
-- and names it; nothing is changed. Rollback SQL is at the end.

-- ───────────────────────── institutions.id_no ─────────────────────────
alter table institutions add column id_no smallint;
update institutions set id_no = substring(code from '([0-9]{3})$')::int;
do $$ declare v_bad text;
begin
  select string_agg(code, ', ' order by code) into v_bad from institutions i
   where i.id_no is null or i.id_no not between 1 and 99
      or exists (select 1 from institutions j where j.id <> i.id and j.id_no = i.id_no);
  if v_bad is not null then
    raise exception '035: institution number (the 3 digits of the code) must be 001-099 and unique; refused for: %', v_bad;
  end if;
end $$;
alter table institutions
  alter column id_no set not null,
  add constraint institutions_id_no_range check (id_no between 1 and 99),
  add constraint institutions_id_no_key unique (id_no);

create or replace function _institution_id_no() returns trigger
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if tg_op = 'INSERT' then
    v := substring(new.code from '([0-9]{3})$')::int;
    -- the same code again is left to the code's unique key (the app says "code taken")
    if v is null or v not between 1 and 99 or exists (select 1 from institutions where id_no = v and code <> new.code) then
      raise exception 'institution_number_unavailable' using errcode = '23514';
    end if;
    new.id_no := v;
  elsif new.id_no is distinct from old.id_no then
    raise exception 'institution number is immutable' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger institutions_id_no before insert or update on institutions
  for each row execute function _institution_id_no();
revoke all on function _institution_id_no() from public, anon, authenticated;

-- ───────────────────────── serial counters (no direct access) ─────────────────────────
create table student_no_counters (
  institution_id uuid not null references institutions(id),
  yy smallint not null check (yy between 0 and 99),
  last_serial int not null check (last_serial >= 0),
  primary key (institution_id, yy)
);
alter table student_no_counters enable row level security;   -- no policy: only the definer functions below touch it
revoke all on student_no_counters from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on student_no_counters from service_role;
  end if;
end $$;

-- ───────────────────────── students: new columns ─────────────────────────
alter table students
  add column student_no text,
  add column father_name text,
  add column mother_name text,
  add column student_phone text,
  add constraint students_student_no_format check (student_no ~ '^[0-9]{8}$'),
  add constraint students_father_name_len check (father_name is null or (length(father_name) between 1 and 100 and father_name = trim(father_name))),
  add constraint students_mother_name_len check (mother_name is null or (length(mother_name) between 1 and 100 and mother_name = trim(mother_name))),
  add constraint students_student_phone_format check (student_phone is null or student_phone ~ '^01[3-9][0-9]{8}$');
alter table students alter column student_code drop not null;   -- the optional old number

-- ───────────────────────── backfill existing students ─────────────────────────
do $$ declare v_bad text;
begin
  select string_agg(distinct i.code, ', ') into v_bad from students s join institutions i on i.id = s.institution_id
   where s.admitted_on < date '2000-01-01' or s.admitted_on >= date '2100-01-01';
  if v_bad is not null then raise exception '035: students admitted outside 2000-2099 in: %', v_bad; end if;
  select string_agg(distinct x.code, ', ') into v_bad from (
    select i.code from students s join institutions i on i.id = s.institution_id
     group by i.code, extract(year from s.admitted_on) having count(*) > 9999) x;
  if v_bad is not null then raise exception '035: more than 9999 admissions in one year in: %', v_bad; end if;
end $$;
with n as (
  select s.id, i.id_no, (extract(year from s.admitted_on)::int % 100) as yy,
         row_number() over (partition by s.institution_id, extract(year from s.admitted_on)
                            order by s.admitted_on, s.created_at, s.id) as rn
    from students s join institutions i on i.id = s.institution_id)
update students s set student_no = lpad(n.id_no::text, 2, '0') || lpad(n.yy::text, 2, '0') || lpad(n.rn::text, 4, '0')
  from n where n.id = s.id;
insert into student_no_counters (institution_id, yy, last_serial)
select institution_id, substring(student_no from 3 for 2)::smallint, max(substring(student_no from 5 for 4)::int)
  from students group by 1, 2;
alter table students alter column student_no set not null;
create unique index students_student_no_key on students (student_no);
do $$ declare s text;
begin
  select n.nspname into s from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_trgm';
  execute format('create index students_no_trgm_idx on students using gin (student_no %I.gin_trgm_ops)', s);
  execute format('create index students_student_phone_trgm_idx on students using gin (student_phone %I.gin_trgm_ops)', s);
end $$;

-- ───────────────────────── assignment (every insert) + immutability ─────────────────────────
create or replace function _next_student_no(p_inst uuid, p_on date) returns text
language plpgsql security definer set search_path = public as $$
declare v_no smallint; v_yy smallint; v_serial int;
begin
  if p_on is null or p_on < date '2000-01-01' or p_on >= date '2100-01-01' then raise exception 'invalid_admitted_on'; end if;
  select id_no into v_no from institutions where id = p_inst;
  if v_no is null then raise exception 'institution_number_unavailable'; end if;
  v_yy := extract(year from p_on)::int % 100;
  insert into student_no_counters as c (institution_id, yy, last_serial) values (p_inst, v_yy, 1)
  on conflict (institution_id, yy) do update set last_serial = c.last_serial + 1
  returning c.last_serial into v_serial;
  if v_serial > 9999 then raise exception 'student_no_exhausted'; end if;
  return lpad(v_no::text, 2, '0') || lpad(v_yy::text, 2, '0') || lpad(v_serial::text, 4, '0');
end $$;

create or replace function _student_no_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.student_no is null then new.student_no := _next_student_no(new.institution_id, new.admitted_on); end if;
  elsif new.student_no is distinct from old.student_no then
    raise exception 'student ID is immutable' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger students_student_no before insert or update on students
  for each row execute function _student_no_guard();
revoke all on function _next_student_no(uuid, date), _student_no_guard() from public, anon, authenticated;

-- ───────────────────────── admission: one student ─────────────────────────
-- Same body as 028, plus three optional fields at the end; the old number (p_code) may now be empty. section, roll and
-- guardian name are still accepted (older callers) but the app no longer sends them.
drop function create_student(text, text, uuid, text, int, text, text, text, date, boolean, jsonb, date, numeric, boolean);
create function create_student(
  p_code text, p_name text, p_class uuid, p_section text default null, p_roll int default null,
  p_guardian_name text default null, p_guardian_phone text default null, p_address text default null,
  p_admitted_on date default null, p_fees_next boolean default false, p_fees jsonb default null,
  p_fees_from date default null, p_backfill_total numeric default null, p_existing boolean default false,
  p_father_name text default null, p_mother_name text default null, p_student_phone text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := _my_inst_or_forbid(); v_id uuid; v_month date := _this_month();
  v_code text := _text(p_code, 0, 30, 'student_code'); v_name text := _text(p_name, 2, 100, 'name');
  v_father text := _text(p_father_name, 0, 100, 'father_name'); v_mother text := _text(p_mother_name, 0, 100, 'mother_name');
  v_sphone text;
  v_on date := _check_admitted_on(coalesce(p_admitted_on, _today()));
  v_existing boolean := coalesce(p_existing, false);
  v_from date; v_list jsonb := p_fees;
  v_total numeric; v_months int; v_fees jsonb; v_no text;
begin
  begin v_sphone := _phone(p_student_phone);
  exception when raise_exception then raise exception 'invalid_student_phone'; end;
  perform _open_class(v_inst, p_class);
  if v_existing then
    v_list := _existing_fees(v_inst, p_class, p_fees);
    v_from := _fees_from(v_on, coalesce(p_fees_from, case when coalesce(p_fees_next, false) then null else v_month end), p_fees_next);
  else
    v_from := _fees_from(v_on, p_fees_from, p_fees_next);
  end if;
  if p_roll is not null and p_roll not between 1 and 99999 then raise exception 'invalid_roll'; end if;
  if v_code is not null then
    perform pg_advisory_xact_lock(hashtext('student_code:' || v_inst::text || lower(v_code)));
    if exists (select 1 from students where institution_id = v_inst and lower(student_code) = lower(v_code)) then
      raise exception 'duplicate_student_code';
    end if;
  end if;
  select coalesce(sum(p.amount), 0), count(distinct p.period) into v_total, v_months from _admission_plan(v_inst, p_class, v_list, v_from) p;
  if v_from < v_month and v_total > 0 and (p_backfill_total is null or p_backfill_total <> v_total) then
    raise exception 'backfill_changed';
  end if;

  insert into students (institution_id, student_code, full_name, class_id, section, roll, guardian_name, guardian_phone, address,
                        admitted_on, father_name, mother_name, student_phone)
  values (v_inst, v_code, v_name, p_class, _text(p_section, 0, 20, 'section'), p_roll, _text(p_guardian_name, 0, 100, 'guardian_name'),
          _phone(p_guardian_phone), _text(p_address, 0, 200, 'address'), v_on, v_father, v_mother, v_sphone)
  returning id, student_no into v_id, v_no;
  insert into student_class_history (institution_id, student_id, to_class_id, kind, effective_month, changed_by)
  values (v_inst, v_id, p_class, 'admission', v_from, auth.uid());
  if v_list is null then
    insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month)
    select v_inst, v_id, cf.fee_type_id, cf.amount, v_from
      from class_fees cf join fee_types f on f.id = cf.fee_type_id and f.is_active where cf.class_id = p_class;
  else
    insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month)
    select v_inst, v_id, x.id, x.amount, v_from from _fee_list(v_inst, v_list) l, unnest(l.ids, l.amts) as x(id, amount);
  end if;
  if v_from <= v_month then perform _generate(v_month, v_inst, v_id); end if;

  select coalesce(jsonb_object_agg(f.name, fa.amount order by f.name), '{}') into v_fees
    from fee_assignments fa join fee_types f on f.id = fa.fee_type_id where fa.student_id = v_id;
  perform _audit(v_inst, 'student_create', v_id, jsonb_strip_nulls(jsonb_build_object('name', v_name, 'student_no', v_no,
    'student_code', v_code, 'father_name', v_father,
    'class', (select name from classes where id = p_class), 'admitted_on', v_on, 'fees_from', v_from, 'fees', v_fees,
    'existing', case when v_existing then true end,
    'months', case when v_from < v_month then v_months end,
    'total', case when v_from < v_month then v_total::numeric(14,2) end)));
  return v_id;
end $$;

-- ───────────────────────── edit (the ID is never edited) ─────────────────────────
-- New shape: the old number is optional; father/mother name and the student's phone are new; section, roll and guardian
-- name are no longer touched (their old values stay).
drop function update_student(uuid, text, text, text, int, text, text, text, date);
create function update_student(
  p_id uuid, p_code text, p_name text, p_father_name text, p_mother_name text, p_student_phone text,
  p_guardian_phone text, p_address text, p_admitted_on date
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := _my_inst_or_forbid(); s students%rowtype; v_changes jsonb := '{}';
  v_code text := _text(p_code, 0, 30, 'student_code'); v_name text := _text(p_name, 2, 100, 'name');
  v_father text := _text(p_father_name, 0, 100, 'father_name'); v_mother text := _text(p_mother_name, 0, 100, 'mother_name');
  v_sphone text; v_phone text := _phone(p_guardian_phone); v_address text := _text(p_address, 0, 200, 'address');
begin
  begin v_sphone := _phone(p_student_phone);
  exception when raise_exception then raise exception 'invalid_student_phone'; end;
  if p_admitted_on is null then raise exception 'invalid_admitted_on'; end if;
  select * into s from students where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  if s.admitted_on is distinct from p_admitted_on then
    perform _check_admitted_on(p_admitted_on);
    if exists (select 1 from fee_obligations o join fee_assignments fa on fa.id = o.assignment_id join fee_types ft on ft.id = fa.fee_type_id
                where o.student_id = p_id and ft.frequency <> 'opening_balance' and o.period < date_trunc('month', p_admitted_on)::date) then
      raise exception 'admission_after_fees';
    end if;
  end if;
  if v_code is not null and lower(v_code) is distinct from lower(s.student_code) then
    perform pg_advisory_xact_lock(hashtext('student_code:' || v_inst::text || lower(v_code)));
    if exists (select 1 from students where institution_id = v_inst and id <> p_id and lower(student_code) = lower(v_code)) then
      raise exception 'duplicate_student_code';
    end if;
  end if;
  if s.student_code is distinct from v_code then v_changes := v_changes || jsonb_build_object('student_code', jsonb_build_array(s.student_code, v_code)); end if;
  if s.full_name is distinct from v_name then v_changes := v_changes || jsonb_build_object('full_name', jsonb_build_array(s.full_name, v_name)); end if;
  if s.father_name is distinct from v_father then v_changes := v_changes || jsonb_build_object('father_name', jsonb_build_array(s.father_name, v_father)); end if;
  if s.mother_name is distinct from v_mother then v_changes := v_changes || jsonb_build_object('mother_name', jsonb_build_array(s.mother_name, v_mother)); end if;
  if s.student_phone is distinct from v_sphone then v_changes := v_changes || jsonb_build_object('student_phone', jsonb_build_array(s.student_phone, v_sphone)); end if;
  if s.guardian_phone is distinct from v_phone then v_changes := v_changes || jsonb_build_object('guardian_phone', jsonb_build_array(s.guardian_phone, v_phone)); end if;
  if s.address is distinct from v_address then v_changes := v_changes || jsonb_build_object('address', jsonb_build_array(s.address, v_address)); end if;
  if s.admitted_on is distinct from p_admitted_on then v_changes := v_changes || jsonb_build_object('admitted_on', jsonb_build_array(s.admitted_on, p_admitted_on)); end if;
  if v_changes = '{}' then return; end if;
  update students set student_code = v_code, full_name = v_name, father_name = v_father, mother_name = v_mother,
    student_phone = v_sphone, guardian_phone = v_phone, address = v_address, admitted_on = p_admitted_on, updated_at = now()
  where id = p_id;
  perform _audit(v_inst, 'student_update', p_id, jsonb_build_object('name', v_name, 'student_no', s.student_no, 'changes', v_changes));
end $$;

-- ───────────────────────── CSV import ─────────────────────────
-- Rows [{code (old number), name, class, father_name, mother_name, student_phone, phone (guardian), admitted_on, fee_start,
-- monthly_fee, previous_balance}] (≤ 500). section and roll are gone (ignored if sent).
-- "Already there" (skipped) and "same row twice in the file", without roll:
--   * with a father's name: class + name + father's name (case and extra spaces ignored);
--   * without one: class + name + a phone (the student's or the guardian's, matched against both);
--   * with neither: no key, never matched; the preview counts these rows (`unkeyed`) so the person can check them.
drop function _import_rows(uuid, jsonb);
create function _import_rows(p_inst uuid, p_rows jsonb)
returns table (line int, code text, name text, class_id uuid, class_name text, class_name_bn text,
  father_name text, mother_name text, student_phone text, phone text, admitted_on date, fee_start date,
  monthly_amount numeric, per_month numeric, previous_balance numeric,
  existing_id uuid, months_now int, charges numeric, past_months int, past_total numeric, unkeyed boolean, error text)
language plpgsql stable security definer set search_path = public as $$
declare v_month date := _this_month(); v_today date := _today();
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'no_rows'; end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'too_many_rows'; end if;
  return query
  with r as (
    select e.ord::int as ln, _norm(e.v->>'code') as code, _norm(e.v->>'name') as name, _norm(e.v->>'class') as cls,
           _norm(e.v->>'father_name') as father, _norm(e.v->>'mother_name') as mother,
           _norm(e.v->>'student_phone') as sphone_t, _norm(e.v->>'phone') as phone_t,
           _norm(e.v->>'admitted_on') as adm_t, _norm(e.v->>'fee_start') as from_t,
           _norm(e.v->>'monthly_fee') as fee_t, _norm(e.v->>'previous_balance') as bal_t
      from jsonb_array_elements(p_rows) with ordinality e(v, ord)),
  p as (
    select r.*,
           (select array_agg(c.id) from classes c where c.institution_id = p_inst and c.archived_at is null
              and (lower(c.name) = lower(r.cls) or lower(c.name_bn) = lower(r.cls))) as cls_ids,
           _try_phone(r.sphone_t) as sphone, _try_phone(r.phone_t) as phone,
           _try_date(r.adm_t) as adm, _try_month(r.from_t) as fs,
           _try_money(r.fee_t) as fee, _try_money(r.bal_t) as bal
      from r),
  c as (
    select p.*, case when cardinality(p.cls_ids) = 1 then p.cls_ids[1] end as cid,
           coalesce(p.adm, least(p.fs, v_today)) as adm_on,
           coalesce(nullif(p.sphone, ''), nullif(p.phone, '')) as kphone
      from p),
  f as (   -- the class's monthly categories (no admission-only / one-time ones)
    select c.ln, count(cf.*) as n_monthly, coalesce(sum(cf.amount), 0) as class_monthly
      from c left join class_fees cf on cf.class_id = c.cid and cf.institution_id = p_inst
             and exists (select 1 from fee_types ft where ft.id = cf.fee_type_id and ft.is_active and ft.frequency = 'monthly' and not ft.admission_only)
     group by c.ln),
  k as (
    select c.*, f.n_monthly, f.class_monthly,
           case when c.fee is not null and c.fee > 0 then c.fee else f.class_monthly end as pm,
           case when c.father is not null or c.kphone is not null then
             (select s.id from students s where s.institution_id = p_inst and s.class_id = c.cid
                 and lower(regexp_replace(trim(s.full_name), '\s+', ' ', 'g')) = lower(c.name)
                 and case when c.father is not null
                          then lower(regexp_replace(trim(coalesce(s.father_name, '')), '\s+', ' ', 'g')) = lower(c.father)
                          else c.kphone in (s.student_phone, s.guardian_phone) end
               order by s.created_at limit 1)
           end as sid,
           count(*) over (partition by c.cid, lower(c.name),
                          coalesce('f:' || lower(c.father), 'p:' || c.kphone, 'line:' || c.ln)) as dup,
           count(*) filter (where c.code is not null) over (partition by lower(c.code)) as dup_code
      from c join f on f.ln = c.ln),
  m as (
    select k.*,
           case when k.fs is not null and k.fs <= v_month then (extract(year from age(v_month, k.fs)) * 12 + extract(month from age(v_month, k.fs)))::int + 1 else 0 end as mnow
      from k)
  select m.ln, m.code, m.name, m.cid, cl.name, cl.name_bn, m.father, m.mother, nullif(m.sphone, ''), nullif(m.phone, ''),
         m.adm_on, m.fs,
         case when m.fee > 0 then m.fee end, m.pm, case when m.bal > 0 then m.bal end, m.sid,
         m.mnow, (m.pm * m.mnow)::numeric(14,2), greatest(m.mnow - 1, 0), (m.pm * greatest(m.mnow - 1, 0))::numeric(14,2),
         m.father is null and m.kphone is null,
         case
           when m.name is null then 'name_required'
           when length(m.name) < 2 or length(m.name) > 100 then 'invalid_name'
           when m.cls is null then 'class_required'
           when coalesce(cardinality(m.cls_ids), 0) = 0 then 'unknown_class'
           when cardinality(m.cls_ids) > 1 then 'ambiguous_class'
           when m.father is not null and length(m.father) > 100 then 'invalid_father_name'
           when m.mother is not null and length(m.mother) > 100 then 'invalid_mother_name'
           when m.sphone is null then 'invalid_student_phone'
           when m.phone is null then 'invalid_phone'
           when m.code is not null and length(m.code) > 30 then 'invalid_student_code'
           when m.from_t is null then 'fee_start_required'
           when m.fs is null or m.fs > (v_month + interval '1 month')::date then 'invalid_month'
           when m.adm_t is not null and m.adm is null then 'invalid_admitted_on'
           when m.adm_on > v_today or m.adm_on < (v_today - interval '5 years')::date then 'invalid_admitted_on'
           when m.fs < date_trunc('month', m.adm_on)::date then 'before_admission'
           when m.fee_t is not null and (m.fee is null or m.fee <= 0) then 'invalid_amount'
           when m.fee_t is not null and m.n_monthly = 0 then 'no_monthly_fee'
           when m.fee_t is not null and m.n_monthly > 1 then 'monthly_fee_ambiguous'
           when m.bal_t is not null and m.bal is null then 'invalid_balance'
           when m.dup > 1 then 'duplicate_row'
           when m.sid is not null then null      -- already there: skipped, whatever its old number
           when m.dup_code > 1 then 'duplicate_code_in_file'
           when m.code is not null and exists (select 1 from students s where s.institution_id = p_inst and lower(s.student_code) = lower(m.code))
             then 'duplicate_student_code'
         end
    from m left join classes cl on cl.id = m.cid
   order by m.ln;
end $$;
revoke all on function _import_rows(uuid, jsonb) from public, anon, authenticated;

create or replace function preview_student_import(p_rows jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v jsonb;
begin
  with r as (select * from _import_rows(v_inst, p_rows)),
  n as (select * from r where error is null and existing_id is null),
  pm as (select min(fee_start) as first_past from n where past_months > 0)
  select jsonb_build_object(
    'rows', jsonb_agg(jsonb_build_object('line', r.line, 'code', r.code, 'name', r.name, 'class_id', r.class_id,
        'class_name', r.class_name, 'class_name_bn', r.class_name_bn, 'father_name', r.father_name, 'mother_name', r.mother_name,
        'student_phone', r.student_phone, 'phone', r.phone,
        'admitted_on', r.admitted_on, 'fee_start', r.fee_start, 'monthly_fee', r.monthly_amount::numeric(12,2)::text,
        'per_month', r.per_month::numeric(12,2)::text, 'previous_balance', r.previous_balance::numeric(12,2)::text,
        'existing', r.existing_id is not null and r.error is null, 'months_now', r.months_now, 'charges', r.charges::text,
        'past_months', r.past_months, 'past_total', r.past_total::text, 'unkeyed', r.unkeyed, 'error', r.error) order by r.line),
    'count', count(*),
    'new', count(*) filter (where r.error is null and r.existing_id is null),
    'existing', count(*) filter (where r.error is null and r.existing_id is not null),
    'errors', count(*) filter (where r.error is not null),
    'unkeyed', count(*) filter (where r.error is null and r.existing_id is null and r.unkeyed),
    'charges', (select coalesce(sum(charges), 0)::numeric(14,2)::text from n),
    'opening', (select coalesce(sum(previous_balance), 0)::numeric(14,2)::text from n),
    'total', (select (coalesce(sum(charges), 0) + coalesce(sum(previous_balance), 0))::numeric(14,2)::text from n),
    'past_rows', (select count(*) from n where past_months > 0),
    'past_total', (select coalesce(sum(past_total), 0)::numeric(14,2)::text from n),
    'past_from', (select first_past from pm),
    'past_to', case when (select first_past from pm) is not null then (_this_month() - interval '1 month')::date end,
    'this_month', _this_month())
  into v from r;
  return v;
end $$;

-- Same as 028 except: no IMP-0001 codes (the trigger gives every student an ID), the old number is stored only when the
-- file has one, the new fields are stored, and the result names the first and last ID created.
create or replace function import_students(p_rows jsonb, p_note text, p_expected_total numeric, p_past_ok boolean, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v_note text := _text(p_note, 3, 300, 'note'); v_done jsonb; v_month date := _this_month();
  r record; v_total numeric(14,2); v_new int; v_skip int; v_charges numeric(14,2); v_opening numeric(14,2);
  v_result jsonb; w record; v_obl int; v_expect int; v_first text; v_last text;
begin
  if p_request_id is null then raise exception 'invalid_request'; end if;
  select result into v_done from bulk_requests where id = p_request_id and institution_id = v_inst and kind = 'student_import';
  if found then return v_done; end if;
  -- One import (or previous-balance writer) per institution at a time; payments are not blocked (024's lock order).
  perform 1 from institutions where id = v_inst for no key update;
  select result into v_done from bulk_requests where id = p_request_id and institution_id = v_inst and kind = 'student_import';
  if found then return v_done; end if;

  drop table if exists _imp;
  create temp table _imp on commit drop as select * from _import_rows(v_inst, p_rows);
  if exists (select 1 from _imp where error is not null) then raise exception 'rows_invalid'; end if;
  select count(*) filter (where existing_id is null), count(*) filter (where existing_id is not null),
         coalesce(sum(charges) filter (where existing_id is null), 0), coalesce(sum(previous_balance) filter (where existing_id is null), 0)
    into v_new, v_skip, v_charges, v_opening from _imp;
  v_total := v_charges + v_opening;
  if p_expected_total is null or p_expected_total <> v_total then raise exception 'preview_changed'; end if;
  if exists (select 1 from _imp where existing_id is null and past_months > 0) and not coalesce(p_past_ok, false) then
    raise exception 'past_not_confirmed';
  end if;

  -- Set-based from here (a loop of 500 single inserts measured ≈ 2 s on Postgres): one statement per table.
  drop table if exists _imc;
  create temp table _imc on commit drop as
    select i.*, gen_random_uuid() as sid from _imp i where i.existing_id is null;
  -- Old numbers: same lock as create_student, taken in order (no deadlock between two imports), then one check.
  perform pg_advisory_xact_lock(hashtext('student_code:' || v_inst::text || lower(code)))
     from (select code from _imc where code is not null order by lower(code)) c;
  if exists (select 1 from _imc c join students s on s.institution_id = v_inst and lower(s.student_code) = lower(c.code)) then
    raise exception 'duplicate_student_code';
  end if;

  -- The trigger gives each row its ID, in file order.
  insert into students (id, institution_id, student_code, full_name, class_id, father_name, mother_name, student_phone,
                        guardian_phone, admitted_on)
  select sid, v_inst, code, name, class_id, father_name, mother_name, student_phone, phone, admitted_on from _imc order by line;
  insert into student_class_history (institution_id, student_id, to_class_id, kind, effective_month, batch_id, changed_by)
  select v_inst, sid, class_id, 'admission', fee_start, p_request_id, auth.uid() from _imc;
  insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month)
  select v_inst, c.sid, cf.fee_type_id, coalesce(c.monthly_amount, cf.amount), c.fee_start
    from _imc c join class_fees cf on cf.class_id = c.class_id and cf.institution_id = v_inst
    join fee_types ft on ft.id = cf.fee_type_id and ft.is_active and ft.frequency = 'monthly' and not ft.admission_only;
  -- The months up to now: _generate's rule (monthly, start … current month; active student of an active institution),
  -- for these students only.
  insert into fee_obligations (institution_id, assignment_id, student_id, period, amount_due)
  select fa.institution_id, fa.id, fa.student_id, gs::date, fa.amount
    from _imc c join fee_assignments fa on fa.student_id = c.sid
    join institutions i on i.id = fa.institution_id and i.status = 'active'
    cross join lateral generate_series(fa.start_month, v_month, interval '1 month') gs
   where fa.start_month <= v_month
  on conflict (assignment_id, period) do nothing;
  get diagnostics v_obl = row_count;
  select coalesce(sum(n.k * c.months_now), 0)::int into v_expect
    from _imc c cross join lateral (select count(*) as k from fee_assignments fa where fa.student_id = c.sid) n;
  if v_obl <> v_expect or (select coalesce(sum(o.amount_due), 0) from fee_obligations o join _imc c on c.sid = o.student_id) <> v_charges then
    raise exception 'preview_changed';
  end if;
  -- Previous balance: 024's single writer (system category, the month before every charge), one per student.
  for r in select sid, previous_balance from _imc where previous_balance is not null order by sid loop
    w := _opening_balance(v_inst, r.sid, r.previous_balance, v_note);
  end loop;
  -- One audit row per student (like a single admission), then one for the batch.
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  select auth.uid(), v_inst, 'student_create', 'student', c.sid::text, jsonb_strip_nulls(jsonb_build_object('name', c.name,
      'student_no', st.student_no, 'student_code', c.code, 'father_name', c.father_name, 'class', c.class_name,
      'admitted_on', c.admitted_on, 'fees_from', c.fee_start, 'fees', f.fees,
      'existing', true, 'months', case when c.fee_start < v_month then c.months_now end,
      'total', case when c.fee_start < v_month then c.charges end,
      'previous_balance', c.previous_balance::numeric(12,2), 'import', p_request_id))
    from _imc c join students st on st.id = c.sid cross join lateral (
      select coalesce(jsonb_object_agg(ft.name, fa.amount order by ft.name), '{}') as fees
        from fee_assignments fa join fee_types ft on ft.id = fa.fee_type_id
       where fa.student_id = c.sid and ft.frequency <> 'opening_balance') f
   order by c.line;
  select min(st.student_no), max(st.student_no) into v_first, v_last from _imc c join students st on st.id = c.sid;
  drop table _imc;

  v_result := jsonb_strip_nulls(jsonb_build_object('created', v_new, 'skipped', v_skip, 'charges', v_charges::text,
    'opening', v_opening::text, 'total', v_total::text, 'batch', p_request_id, 'first_no', v_first, 'last_no', v_last));
  insert into bulk_requests (id, institution_id, kind, result, created_by) values (p_request_id, v_inst, 'student_import', v_result, auth.uid());
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'student_import', 'student', null,
          jsonb_build_object('created', v_new, 'skipped', v_skip, 'charges', v_charges, 'opening', v_opening, 'note', v_note,
            'request', p_request_id));
  drop table _imp;
  return v_result;
end $$;

-- ───────────────────────── bulk previous balance: match by ID (or old number) ─────────────────────────
-- 024 matched the `code` column by the student code only; students admitted from now on have no code. A value that is
-- an ID (8 digits, dashes allowed) matches student_no; anything else matches the old number.
create or replace function _opening_rows(p_inst uuid, p_rows jsonb)
returns table (line int, code text, student_id uuid, name text, status student_status, amount numeric, note text, error text)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'no_rows'; end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'too_many_rows'; end if;
  return query
  with r0 as (
    select (e.ord)::int as line, nullif(trim(coalesce(e.v->>'code', '')), '') as code,
           nullif(trim(coalesce(e.v->>'amount', '')), '') as amount_text,
           nullif(regexp_replace(trim(coalesce(e.v->>'note', '')), '\s+', ' ', 'g'), '') as note
      from jsonb_array_elements(p_rows) with ordinality e(v, ord)),
  r as (   -- the match key, worked out once: an ID (8 digits) or the old number (lower case)
    select r0.*,
           case when r0.code ~ '^[0-9][0-9-]*$' and length(regexp_replace(r0.code, '\D', '', 'g')) = 8
                then regexp_replace(r0.code, '\D', '', 'g') end as no
      from r0),
  j as (
    select r.*, s.id as sid, s.full_name, s.status as st,
           case when r.amount_text ~ '^\d{1,8}(\.\d{1,2})?$' then r.amount_text::numeric end as amt,
           count(*) over (partition by s.id, case when s.id is null then lower(r.code) end) as dup
      from r left join lateral (
        -- Two plain branches (never one CASE in the WHERE, which no index can serve: measured 267 ms for 500 rows on
        -- 6,000 students against 23 ms before): the unique student_no index, or the old number's index.
        select x.* from (
          select s.id, s.full_name, s.status from students s
           where r.no is not null and s.student_no = r.no and s.institution_id = p_inst
          union all
          select s.id, s.full_name, s.status from students s
           where r.no is null and s.institution_id = p_inst and lower(s.student_code) = lower(r.code)) x
         limit 1) s on true)
  select j.line, j.code, j.sid, j.full_name, j.st, j.amt, j.note,
         case when j.code is null then 'code_required'
              when j.sid is null then 'unknown_student'
              when j.dup > 1 then 'duplicate_row'
              when j.amt is null or j.amt <= 0 or j.amt > 10000000 then 'invalid_amount'
              when j.note is not null and (length(j.note) < 3 or length(j.note) > 300) then 'invalid_note'
              when _has_opening(p_inst, j.sid) then 'opening_exists'
         end
    from j order by j.line;
end $$;

-- ───────────────────────── lists, search, exports: + student_no (and the new fields where phones are shown) ─────────────────────────
-- Return columns are appended (older callers keep working); section/roll stay in the output for old rows but no longer
-- order the lists. The Super Admin list returns the ID but never a phone.

create or replace function _student_list_sql(p_class uuid, p_section text, p_status student_status, p_q text, p_inst uuid, p_dues_only boolean)
returns text language sql immutable set search_path = public as $$
  select 'with f as (
    select s.*, c.sort_order as c_order, c.name as c_name, count(*) over () as total
      from students s left join classes c on c.id = s.class_id
     where true'
    || case when p_inst is not null then ' and s.institution_id = $1' else '' end
    || case when p_class is not null then ' and s.class_id = $2' else '' end
    || case when p_section is not null then ' and s.section = $3' else '' end
    || case when p_status is not null then ' and s.status = $4' else '' end
    || case when nullif(trim(coalesce(p_q, '')), '') is not null then
         ' and (s.full_name ilike $5 or s.student_code ilike $5'
         || case when length(regexp_replace(p_q, '\D', '', 'g')) >= 4 then ' or s.guardian_phone like $6 or s.student_phone like $6 or s.student_no like $6' else '' end || ')'
       else '' end
    || case when coalesce(p_dues_only, false) then '
       and exists (select 1 from fee_obligations o where o.institution_id = s.institution_id and o.student_id = s.id
                    and o.amount_due > coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id
                                                  and p.status = ''confirmed'' where a.obligation_id = o.id), 0)
                                     + coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0))'
       else '' end
    || '
     order by c.sort_order nulls last, c.name, s.full_name, s.id
     limit $7 offset $8)
  select f.id, f.student_code, f.full_name, f.class_id, f.section, f.roll, f.guardian_name, f.guardian_phone, f.status,
         coalesce(d.outstanding, 0)::numeric(14,2), coalesce(d.items, 0)::int, d.oldest, lp.paid_at, f.total, f.photo_thumb_path,
         f.student_no, f.father_name, f.student_phone
    from f
    left join lateral (
      select sum(b.out) filter (where b.out > 0) as outstanding, count(*) filter (where b.out > 0) as items,
             min(b.period) filter (where b.out > 0) as oldest
        from (select o.period, o.amount_due
                     - coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id
                                  and p.status = ''confirmed'' where a.obligation_id = o.id), 0)
                     - coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0) as out
                from fee_obligations o where o.institution_id = f.institution_id and o.student_id = f.id) b) d on true
    left join lateral (select max(p.paid_at) as paid_at from payments p
                        where p.institution_id = f.institution_id and p.student_id = f.id and p.status = ''confirmed'') lp on true
   order by f.c_order nulls last, f.c_name, f.full_name, f.id';
$$;

drop function student_list(uuid, text, student_status, text, int, int, uuid, boolean);
create function student_list(
  p_class uuid default null, p_section text default null, p_status student_status default null, p_q text default null,
  p_limit int default 50, p_offset int default 0, p_inst uuid default null, p_dues_only boolean default false
) returns table (id uuid, student_code text, full_name text, class_id uuid, section text, roll int, guardian_name text,
                 guardian_phone text, status student_status, outstanding numeric, due_items int, oldest_due date,
                 last_paid_at timestamptz, total bigint, photo_thumb_path text,
                 student_no text, father_name text, student_phone text)
language plpgsql stable security invoker set search_path = public as $$
declare
  v_q text := nullif(trim(coalesce(p_q, '')), '');
  v_like text := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_phone text := '%' || regexp_replace(coalesce(p_q, ''), '\D', '', 'g') || '%';
begin
  return query execute _student_list_sql(p_class, nullif(trim(p_section), ''), p_status, v_q, p_inst, p_dues_only)
    using p_inst, p_class, nullif(trim(p_section), ''), p_status, v_like, v_phone,
          least(greatest(coalesce(p_limit, 50), 1), 100), greatest(coalesce(p_offset, 0), 0);
end $$;

drop function sa_student_list(uuid, uuid, student_status, text, boolean, int, int);
create function sa_student_list(
  p_inst uuid default null, p_class uuid default null, p_status student_status default null, p_q text default null,
  p_dues_only boolean default false, p_limit int default 50, p_offset int default 0
) returns table (id uuid, institution_id uuid, institution_name text, institution_name_bn text, institution_code text,
                 student_code text, full_name text, class_name text, class_name_bn text, section text, roll int,
                 status student_status, outstanding numeric, last_paid_at timestamptz, photo_thumb_path text, total bigint, student_no text)
language plpgsql stable security invoker set search_path = public as $$
declare
  v_q text := nullif(trim(coalesce(p_q, '')), '');
  v_like text := '%' || replace(replace(replace(coalesce(v_q, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_digits text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
  v_sql text;
begin
  perform _require_super_admin();
  v_sql := 'with f as (
    select s.id, s.institution_id, s.student_code, s.student_no, s.full_name, s.class_id, s.section, s.roll, s.status, s.photo_thumb_path,
           i.name as i_name, i.name_bn as i_name_bn, i.code as i_code, c.name as c_name, c.name_bn as c_name_bn,
           c.sort_order as c_order, count(*) over () as total
      from students s join institutions i on i.id = s.institution_id left join classes c on c.id = s.class_id
     where true'
    || case when p_inst is not null then ' and s.institution_id = $1' else '' end
    || case when p_class is not null then ' and s.class_id = $2' else '' end
    || case when p_status is not null then ' and s.status = $3' else '' end
    || case when v_q is not null then
         ' and (s.full_name ilike $4 or s.student_code ilike $4'
         || case when length(v_digits) >= 4 then ' or s.guardian_phone like $5 or s.student_phone like $5 or s.student_no like $5' else '' end || ')'
       else '' end
    || case when coalesce(p_dues_only, false) then '
       and exists (select 1 from fee_obligations o where o.institution_id = s.institution_id and o.student_id = s.id
                    and o.amount_due > coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id
                                                  and p.status = ''confirmed'' where a.obligation_id = o.id), 0)
                                     + coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0))'
       else '' end
    || '
     order by i.name, i.id, c.sort_order nulls last, c.name, s.full_name, s.id
     limit $6 offset $7)
  select f.id, f.institution_id, f.i_name, f.i_name_bn, f.i_code, f.student_code, f.full_name, f.c_name, f.c_name_bn,
         f.section, f.roll, f.status, coalesce(d.outstanding, 0)::numeric(14,2), lp.paid_at, f.photo_thumb_path, f.total, f.student_no
    from f
    left join lateral (
      select sum(b.out) filter (where b.out > 0) as outstanding
        from (select o.amount_due
                     - coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id
                                  and p.status = ''confirmed'' where a.obligation_id = o.id), 0)
                     - coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0) as out
                from fee_obligations o where o.institution_id = f.institution_id and o.student_id = f.id) b) d on true
    left join lateral (select max(p.paid_at) as paid_at from payments p
                        where p.institution_id = f.institution_id and p.student_id = f.id and p.status = ''confirmed'') lp on true
   order by f.i_name, f.institution_id, f.c_order nulls last, f.c_name, f.full_name, f.id';
  return query execute v_sql
    using p_inst, p_class, p_status, v_like, '%' || v_digits || '%',
          least(greatest(coalesce(p_limit, 50), 1), 100), greatest(coalesce(p_offset, 0), 0);
end $$;

create or replace function _dues_sql(p_class uuid, p_section text, p_status student_status, p_month date, p_sort text,
  p_paged boolean)
returns text language sql immutable set search_path = public as $$
  select 'with pa as (select a.obligation_id, sum(a.amount) as paid
           from payment_allocations a join payments p on p.id = a.payment_id and p.status = ''confirmed''
          where p.institution_id = $1 and a.institution_id = $1 group by a.obligation_id),
  wv as (select w.obligation_id, sum(w.amount) as waived from fee_waivers w where w.institution_id = $1
          group by w.obligation_id),
  d as (select o.student_id, sum(x.remaining) as outstanding, count(*) as items, min(o.period) as oldest
          from fee_obligations o left join pa on pa.obligation_id = o.id left join wv on wv.obligation_id = o.id
          cross join lateral (select o.amount_due - coalesce(pa.paid, 0) - coalesce(wv.waived, 0) as remaining) x
         where o.institution_id = $1 and x.remaining > 0'
    || case when p_month is not null then ' and o.period = $5' else '' end
    || ' group by o.student_id),
  f as (select s.id, s.student_code, s.full_name, s.class_id, s.section, s.roll, s.guardian_name, s.guardian_phone, s.status,
               s.student_no, s.father_name, s.student_phone,
               d.outstanding, d.items, d.oldest, c.sort_order as c_order, c.name as c_name,
               count(*) over () as total, sum(d.outstanding) over () as total_due, min(d.oldest) over () as oldest_all
          from d join students s on s.id = d.student_id and s.institution_id = $1
          left join classes c on c.id = s.class_id
         where true'
    || case when p_class is not null then ' and s.class_id = $2' else '' end
    || case when p_section is not null then ' and s.section = $3' else '' end
    || case when p_status is not null then ' and s.status = $4' else '' end
    || ' order by ' || case when p_sort = 'oldest' then 'd.oldest, ' else '' end
    || 'd.outstanding desc, c.sort_order nulls last, c.name, s.full_name, s.id'
    || case when p_paged then ' limit $6 offset $7' else ' limit $6' end || ')
  select f.id, f.student_code, f.full_name, f.class_id, f.section, f.roll, f.guardian_name, f.guardian_phone, f.status,
         f.outstanding::numeric(14,2), f.items::int, f.oldest, lp.paid_at, f.total, f.total_due::numeric(14,2), f.oldest_all,
         f.student_no, f.father_name, f.student_phone
    from f
    left join lateral (select max(p.paid_at) as paid_at from payments p
                        where p.institution_id = $1 and p.student_id = f.id and p.status = ''confirmed'') lp on true
   order by ' || case when p_sort = 'oldest' then 'f.oldest, ' else '' end
    || 'f.outstanding desc, f.c_order nulls last, f.c_name, f.full_name, f.id';
$$;

drop function dues_list(uuid, text, student_status, date, text, int, int, uuid);
create function dues_list(
  p_class uuid default null, p_section text default null, p_status student_status default null, p_month date default null,
  p_sort text default 'amount', p_limit int default 50, p_offset int default 0, p_inst uuid default null
) returns table (id uuid, student_code text, full_name text, class_id uuid, section text, roll int, guardian_name text,
                 guardian_phone text, status student_status, outstanding numeric, due_items int, oldest_due date,
                 last_paid_at timestamptz, total bigint, total_due numeric, oldest_all date,
                 student_no text, father_name text, student_phone text)
language plpgsql stable security invoker set search_path = public as $$
declare v_inst uuid := coalesce(p_inst, my_institution_id()); v_section text := nullif(trim(coalesce(p_section, '')), '');
  v_month date := date_trunc('month', p_month)::date;
begin
  if v_inst is null then return; end if;
  return query execute _dues_sql(p_class, v_section, p_status, v_month, p_sort, true)
    using v_inst, p_class, v_section, p_status, v_month,
          least(greatest(coalesce(p_limit, 50), 1), 100), greatest(coalesce(p_offset, 0), 0);
end $$;

create or replace function dues_export(p_class uuid default null, p_section text default null, p_status student_status default null,
  p_month date default null, p_sort text default 'amount', p_inst uuid default null, p_max int default 20000)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare v_inst uuid := coalesce(p_inst, my_institution_id()); v_section text := nullif(trim(coalesce(p_section, '')), '');
  v_month date := date_trunc('month', p_month)::date; v_max int := least(greatest(coalesce(p_max, 20000), 1), 20000); v jsonb;
begin
  if v_inst is null then return jsonb_build_object('rows', '[]'::jsonb, 'more', false); end if;
  execute 'select jsonb_build_object(''rows'', coalesce(jsonb_agg(to_jsonb(r) - ''total'' - ''total_due'' - ''oldest_all'' - ''n''
             order by r.n) filter (where r.n <= $8), ''[]''), ''more'', count(*) > $8)
             from (select q.*, row_number() over () as n from (' || _dues_sql(p_class, v_section, p_status, v_month, p_sort, false)
          || ') q (id, student_code, full_name, class_id, section, roll, guardian_name, guardian_phone, status, outstanding,
                   due_items, oldest_due, last_paid_at, total, total_due, oldest_all, student_no, father_name, student_phone)) r'
    into v using v_inst, p_class, v_section, p_status, v_month, v_max + 1, 0, v_max;
  return v;
end $$;

create or replace function receipt_data(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  select jsonb_build_object(
    'id', p.id, 'receipt_no', p.receipt_no, 'amount', p.amount::text, 'method', p.method, 'reference', p.reference, 'note', p.note,
    'paid_at', p.paid_at, 'status', p.status, 'void_reason', p.void_reason, 'voided_at', p.voided_at,
    'voided_by', vb.full_name, 'received_by', cb.full_name,
    'dues_before', p.dues_before::text, 'dues_after', (p.dues_before - p.amount)::text,
    'institution', jsonb_build_object('name', i.name, 'name_bn', i.name_bn, 'code', i.code, 'address', i.address, 'phone', i.phone, 'eiin', i.eiin),
    'student', jsonb_build_object('id', s.id, 'code', s.student_code, 'student_no', s.student_no, 'name', s.full_name,
       'class_name', coalesce(p.student_class, c.name), 'section', case when p.dues_before is not null then p.student_section else s.section end,
       'roll', case when p.dues_before is not null then p.student_roll else s.roll end,
       -- 024: the status when paid (snapshot); older payments show today's status.
       'status', coalesce(p.student_status, s.status), 'status_now', s.status),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'name_bn', l.name_bn, 'frequency', l.frequency,
        'period', l.period, 'amount', l.amount::text, 'settled', l.settled) order by l.period, l.created_at, l.obligation_id)
      from (select a.obligation_id, a.amount, o.period, o.created_at, ft.name, ft.name_bn, ft.frequency,
                   -- settled by the time of this payment: everything paid on it up to this payment, plus waivers
                   (select coalesce(sum(a2.amount), 0) from payment_allocations a2 join payments p2 on p2.id = a2.payment_id
                     where a2.obligation_id = o.id and (p2.id = p.id or (p2.status = 'confirmed' and p2.created_at < p.created_at)))
                   + (select coalesce(sum(w.amount), 0) from fee_waivers w where w.obligation_id = o.id and w.created_at < p.created_at)
                   >= o.amount_due as settled
              from payment_allocations a join fee_obligations o on o.id = a.obligation_id
              join fee_assignments fa on fa.id = o.assignment_id join fee_types ft on ft.id = fa.fee_type_id
             where a.payment_id = p.id) l), '[]'))
  into v
  from payments p
  join institutions i on i.id = p.institution_id
  join students s on s.id = p.student_id
  left join classes c on c.id = s.class_id
  left join profiles cb on cb.id = p.created_by
  left join profiles vb on vb.id = p.voided_by
  where p.id = p_id and (p.institution_id = my_institution_id() or is_super_admin());
  return v; -- null = not found / not yours
end $$;

create or replace function student_statement(p_id uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  with s as (select * from students where id = p_id),
  -- Same arithmetic as v_obligation_balances (due − confirmed payments − waivers), written per obligation so the
  -- student filter reaches the index: joining the grouped view scanned the whole institution (load test, 6,000 students: 165 ms → 3 ms).
  ob as (
    select o.id, o.period, o.amount_due, o.created_at, ft.name, ft.name_bn, ft.frequency,
           coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
                      where a.obligation_id = o.id), 0)::numeric(12,2) as amount_paid,
           coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0)::numeric(12,2) as amount_waived
      from s join fee_obligations o on o.institution_id = s.institution_id and o.student_id = s.id
      join fee_assignments fa on fa.id = o.assignment_id join fee_types ft on ft.id = fa.fee_type_id),
  b as (select ob.*, (ob.amount_due - ob.amount_paid - ob.amount_waived)::numeric(12,2) as amount_outstanding from ob),
  pay as (select p.* from s join payments p on p.institution_id = s.institution_id and p.student_id = s.id)
  select jsonb_build_object(
    'institution', (select jsonb_build_object('name', i.name, 'name_bn', i.name_bn, 'code', i.code, 'address', i.address, 'phone', i.phone, 'eiin', i.eiin)
                      from institutions i where i.id = s.institution_id),
    'student', jsonb_build_object('id', s.id, 'code', s.student_code, 'student_no', s.student_no, 'name', s.full_name, 'status', s.status,
       'class_name', c.name, 'section', s.section, 'roll', s.roll, 'admitted_on', s.admitted_on,
       'guardian_name', s.guardian_name, 'guardian_phone', s.guardian_phone,
       'father_name', s.father_name, 'mother_name', s.mother_name, 'student_phone', s.student_phone),
    'totals', (select jsonb_build_object('due', coalesce(sum(amount_due), 0)::numeric(14,2)::text, 'paid', coalesce(sum(amount_paid), 0)::numeric(14,2)::text,
        'waived', coalesce(sum(amount_waived), 0)::numeric(14,2)::text,
        'outstanding', coalesce(sum(amount_outstanding) filter (where amount_outstanding > 0), 0)::numeric(14,2)::text) from b),
    'charges', coalesce((select jsonb_agg(jsonb_build_object('period', period, 'name', name, 'name_bn', name_bn, 'frequency', frequency,
        'due', amount_due::text, 'paid', amount_paid::text, 'waived', amount_waived::text, 'outstanding', amount_outstanding::text) order by period, created_at, id)
      from (select * from b order by period, created_at, id limit 600) x), '[]'),
    'charges_more', (select count(*) > 600 from b),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('receipt_no', receipt_no, 'paid_at', paid_at, 'amount', amount::text, 'method', method,
        'reference', reference, 'status', status, 'void_reason', void_reason) order by paid_at, id)
      from (select * from pay order by paid_at, id limit 600) y), '[]'),
    'payments_more', (select count(*) > 600 from pay),
    'today', _today())
  from s left join classes c on c.id = s.class_id;
$$;

create or replace function collect_options(p_student uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  with s as (select * from students where id = p_student),
  -- Same arithmetic as v_obligation_balances (due − confirmed payments − waivers), written per obligation so the
  -- student filter reaches the index: joining the grouped view scanned the whole institution (load test, 6,000 students: 165 ms → 3 ms).
  ob as (
    select o.id, o.period, o.amount_due, o.created_at, ft.name, ft.name_bn, ft.frequency,
           coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
                      where a.obligation_id = o.id), 0)::numeric(12,2) as amount_paid,
           coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0)::numeric(12,2) as amount_waived
      from s join fee_obligations o on o.institution_id = s.institution_id and o.student_id = s.id
      join fee_assignments fa on fa.id = o.assignment_id join fee_types ft on ft.id = fa.fee_type_id),
  b as (select ob.*, (ob.amount_due - ob.amount_paid - ob.amount_waived)::numeric(12,2) as amount_outstanding from ob)
  select jsonb_build_object(
    'student', jsonb_build_object('id', s.id, 'code', s.student_code, 'student_no', s.student_no, 'name', s.full_name, 'status', s.status,
       'class_name', c.name, 'class_name_bn', c.name_bn, 'section', s.section, 'roll', s.roll),
    'totals', (select jsonb_build_object('due', coalesce(sum(amount_due), 0)::numeric(14,2)::text, 'paid', coalesce(sum(amount_paid), 0)::numeric(14,2)::text,
        'waived', coalesce(sum(amount_waived), 0)::numeric(14,2)::text,
        'outstanding', coalesce(sum(amount_outstanding) filter (where amount_outstanding > 0), 0)::numeric(14,2)::text) from b),
    'this_month', jsonb_build_object('month', _this_month(), 'state', (
        select case when count(*) = 0 then 'none' when sum(amount_outstanding) <= 0 then 'paid'
                    when sum(amount_paid) > 0 then 'part' else 'due' end
          from b where period = _this_month() and frequency = 'monthly')),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'period', period, 'name', name, 'name_bn', name_bn,
        'frequency', frequency, 'due', amount_due::text, 'paid', amount_paid::text, 'waived', amount_waived::text, 'outstanding', amount_outstanding::text)
        order by period, created_at, id)
      from b where amount_outstanding > 0), '[]'))
  from s left join classes c on c.id = s.class_id;
$$;

create or replace function opening_candidates(p_class uuid, p_section text default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'code', s.student_code, 'student_no', s.student_no, 'name', s.full_name, 'section', s.section,
      'roll', s.roll, 'status', s.status, 'has_opening', _has_opening(s.institution_id, s.id))
      order by s.full_name, s.id), '[]')
    from (select * from students where institution_id = _my_inst_or_forbid() and class_id = p_class
            and (nullif(trim(p_section), '') is null or section = trim(p_section))
          order by full_name, id limit 500) s;
$$;

create or replace function dashboard_data(p_inst uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public
-- Planned with the real institution id every call (a generic plan guessed wrong in 5.3b's dues_list).
set plan_cache_mode = force_custom_plan as $$
declare
  v_inst uuid := coalesce(p_inst, my_institution_id());
  v_today date := _today();
  v_m0 date := date_trunc('month', _today())::date;
  v_pm0 date := (date_trunc('month', _today()) - interval '1 month')::date;
  v_t0 timestamptz; v_t1 timestamptz; v_m_start timestamptz; v_pm_start timestamptz; v_pm_end timestamptz;
  v_out jsonb;
begin
  if not _can_read_institution(v_inst) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_t0 := v_today::timestamp at time zone 'Asia/Dhaka';
  v_t1 := (v_today + 1)::timestamp at time zone 'Asia/Dhaka';
  v_m_start := v_m0::timestamp at time zone 'Asia/Dhaka';
  v_pm_start := v_pm0::timestamp at time zone 'Asia/Dhaka';
  -- The same days of last month: 1 … today's day number (capped at the end of last month: 31 March ↔ 1–28 February).
  v_pm_end := least(v_pm0 + (v_today - v_m0 + 1), v_m0)::timestamp at time zone 'Asia/Dhaka';

  with pay as materialized (
    select coalesce(sum(p.amount) filter (where p.paid_at >= v_t0 and p.paid_at < v_t1), 0) as today_sum,
           count(*) filter (where p.paid_at >= v_t0 and p.paid_at < v_t1) as today_n,
           coalesce(sum(p.amount) filter (where p.paid_at >= v_m_start and p.paid_at < v_t1), 0) as month_sum,
           count(*) filter (where p.paid_at >= v_m_start and p.paid_at < v_t1) as month_n,
           coalesce(sum(p.amount) filter (where p.paid_at >= v_pm_start and p.paid_at < v_pm_end), 0) as prev_sum
      from payments p
     where p.institution_id = v_inst and p.status = 'confirmed' and p.paid_at >= v_pm_start and p.paid_at < v_t1
  ),
  pa as (
    select a.obligation_id, sum(a.amount) as paid
      from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
     where a.institution_id = v_inst and p.institution_id = v_inst group by a.obligation_id),
  wv as (select w.obligation_id, sum(w.amount) as waived from fee_waivers w where w.institution_id = v_inst group by w.obligation_id),
  ob as materialized (
    select o.student_id, sum(x.remaining) as outstanding, min(o.period) as oldest
      from fee_obligations o left join pa on pa.obligation_id = o.id left join wv on wv.obligation_id = o.id
      cross join lateral (select o.amount_due - coalesce(pa.paid, 0) - coalesce(wv.waived, 0) as remaining) x
     where o.institution_id = v_inst and x.remaining > 0
     group by o.student_id),
  st as materialized (
    select s.id, s.student_code, s.student_no, s.full_name, s.class_id, s.section, s.status, ob.outstanding, ob.oldest
      from students s left join ob on ob.student_id = s.id
     where s.institution_id = v_inst),
  cls as (
    select c.id, c.name, c.name_bn, c.sort_order,
           count(st.id) filter (where st.status = 'active')::int as active,
           count(st.id) filter (where st.outstanding > 0)::int as owing,
           coalesce(sum(st.outstanding), 0)::numeric(14,2) as due
      from classes c left join st on st.class_id = c.id
     where c.institution_id = v_inst and c.archived_at is null
     group by c.id),
  fin as materialized (select * from _financials(v_inst))
  select jsonb_build_object(
    'today', v_today,
    'institution', (select jsonb_build_object('name', i.name, 'name_bn', i.name_bn, 'code', i.code) from institutions i where i.id = v_inst),
    'collections', (select jsonb_build_object(
        'today', today_sum::numeric(14,2), 'today_count', today_n,
        'month', month_sum::numeric(14,2), 'month_count', month_n,
        'prev_same_days', prev_sum::numeric(14,2),
        -- percent change vs the same days of last month, 0 decimals; null when last month had nothing to compare.
        'change_pct', case when prev_sum > 0 then round((month_sum - prev_sum) * 100 / prev_sum) end) from pay),
    'dues', jsonb_build_object(
        'total', (select coalesce(sum(outstanding), 0)::numeric(14,2) from st),
        'students', (select count(*) filter (where outstanding > 0) from st),
        -- dues of students without a class (not in any class row below, still in the total)
        'no_class', (select coalesce(sum(outstanding), 0)::numeric(14,2) from st where class_id is null)),
    'classes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'name_bn', name_bn,
        'active', active, 'owing', owing, 'due', due) order by sort_order nulls last, name)
      from cls where active > 0 or due > 0), '[]'),
    'top', coalesce((select jsonb_agg(x.t order by x.n) from (
        select jsonb_build_object('id', st.id, 'code', st.student_code, 'student_no', st.student_no, 'name', st.full_name,
               'class', c.name, 'class_bn', c.name_bn, 'section', st.section, 'status', st.status,
               'oldest', to_char(st.oldest, 'YYYY-MM'), 'due', st.outstanding::numeric(14,2)) as t,
               row_number() over (order by st.outstanding desc, st.full_name, st.id) as n
          from st left join classes c on c.id = st.class_id
         where st.outstanding > 0
         order by st.outstanding desc, st.full_name, st.id limit 5) x), '[]'),
    'payments', coalesce((select jsonb_agg(x.t order by x.n) from (
        select jsonb_build_object('id', p.id, 'receipt', p.receipt_no, 'paid_at', p.paid_at, 'amount', p.amount::numeric(14,2),
               'method', p.method, 'student_id', p.student_id, 'name', s.full_name, 'code', s.student_code, 'student_no', s.student_no,
               'class', p.student_class, 'section', p.student_section) as t,
               row_number() over (order by p.paid_at desc, p.id desc) as n
          from payments p join students s on s.id = p.student_id
         where p.institution_id = v_inst and p.status = 'confirmed'
         order by p.paid_at desc, p.id desc limit 5) x), '[]'),
    'expenses', coalesce((select jsonb_agg(x.t order by x.n) from (
        select jsonb_build_object('id', e.id, 'date', e.expense_date, 'amount', e.amount::numeric(14,2),
               'category_code', fc.code, 'category_name', fc.name, 'note', e.description,
               'paid_by', e.paid_by, 'recorder', rp.full_name) as t,
               row_number() over (order by e.expense_date desc, e.created_at desc, e.id) as n
          from expenses e join finance_categories fc on fc.id = e.category_id
          left join profiles rp on rp.id = e.created_by
         where e.institution_id = v_inst and e.status = 'confirmed'
         order by e.expense_date desc, e.created_at desc, e.id limit 5) x), '[]'),
    'remittances', coalesce((select jsonb_agg(x.t order by x.n) from (
        select jsonb_build_object('id', r.id, 'ps_no', r.ps_no, 'amount', r.amount::numeric(14,2), 'status', r.status,
               'submitted_at', r.submitted_at, 'method', r.method) as t,
               row_number() over (order by r.submitted_at desc, r.id desc) as n
          from remittance_submissions r
         where r.institution_id = v_inst
         order by r.submitted_at desc, r.id desc limit 3) x), '[]'),
    'finance', (select jsonb_build_object('available', f.available::numeric(14,2), 'pending', f.pending_remittance::numeric(14,2),
        'cap', f.available_to_remit::numeric(14,2),
        'pending_count', (select count(*) from remittance_submissions r where r.institution_id = v_inst and r.status = 'pending'),
        'pending_since', (select min(r.submitted_at) from remittance_submissions r where r.institution_id = v_inst and r.status = 'pending'))
      from fin f))
  into v_out;
  return v_out;
end $$;

-- ───────────────────────── grants ─────────────────────────
do $$ declare f text; begin
  foreach f in array array[
    'create_student(text, text, uuid, text, int, text, text, text, date, boolean, jsonb, date, numeric, boolean, text, text, text)',
    'update_student(uuid, text, text, text, text, text, text, text, date)',
    'student_list(uuid, text, student_status, text, int, int, uuid, boolean)',
    'sa_student_list(uuid, uuid, student_status, text, boolean, int, int)',
    'dues_list(uuid, text, student_status, date, text, int, int, uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ───────────────────────── rollback (schema only; run by hand if ever needed) ─────────────────────────
-- Students created after 035 keep their ID in student_code (so nothing is lost), then:
--   update students set student_code = coalesce(student_code, student_no);
--   drop trigger students_student_no on students;  drop trigger institutions_id_no on institutions;
--   drop function _student_no_guard(), _next_student_no(uuid, date), _institution_id_no();
--   drop function create_student(text, text, uuid, text, int, text, text, text, date, boolean, jsonb, date, numeric, boolean, text, text, text);
--   drop function update_student(uuid, text, text, text, text, text, text, text, date);
--   drop function student_list(uuid, text, student_status, text, int, int, uuid, boolean);
--   drop function sa_student_list(uuid, uuid, student_status, text, boolean, int, int);
--   drop function dues_list(uuid, text, student_status, date, text, int, int, uuid);
--   drop function _import_rows(uuid, jsonb);
--   drop index students_no_trgm_idx, students_student_phone_trgm_idx, students_student_no_key;
--   alter table students alter column student_code set not null, drop column student_no, drop column father_name,
--     drop column mother_name, drop column student_phone;
--   drop table student_no_counters;
--   alter table institutions drop column id_no;
-- then re-run, from the migrations bundle, the definitions these replaced: create_student, preview_student_import,
-- _import_rows, import_students (028); update_student, _student_list_sql/student_list (030; 022b for update_student);
-- sa_student_list (031); _dues_sql, dues_list, dues_export, receipt_data, opening_candidates, _opening_rows,
-- student_statement, collect_options (023); dashboard_data (029); with their grants.
