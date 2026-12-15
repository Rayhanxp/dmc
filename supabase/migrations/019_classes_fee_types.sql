-- 019: classes (bilingual names, level, order, archive), class templates, class default fees, fee categories —
--      all written ONLY through audited SECURITY DEFINER functions (plan: docs/plans/phase-5-institution.md, PR 5.1).
--
-- Can run in one go (no enum change). Applied migrations 003/008 are not edited; what changes is replaced here.
-- Direct client writes are removed for `classes` and `fee_types` (policies + grants). `students` and `fee_assignments`
-- keep their direct-write policies until PR 5.2 replaces those writers too.

-- ───────────────────────── classes ─────────────────────────
alter table classes
  add column name_bn text,
  add column level text,
  add column sort_order int not null default 0,
  add column archived_at timestamptz,
  add column updated_at timestamptz not null default now(),
  add constraint classes_name_len check (length(trim(name)) between 1 and 60 and name = trim(name)),
  add constraint classes_name_bn_len check (name_bn is null or (length(trim(name_bn)) between 1 and 60 and name_bn = trim(name_bn))),
  add constraint classes_level_check check (level is null or level in ('ssc_voc', 'hsc_bmt', 'degree', 'masters')),
  add constraint classes_sort_check check (sort_order between 0 and 999);
create index classes_inst_order_idx on classes (institution_id, sort_order, name);

-- Global, read-only list shipped with Kosh. A template is a suggestion, never data: nothing is created until an admin picks it.
create table class_templates (
  key text primary key,
  level text not null check (level in ('ssc_voc', 'hsc_bmt', 'degree', 'masters')),
  name text not null unique,
  name_bn text not null,
  board text not null,
  sort_order int not null
);
insert into class_templates (key, level, name, name_bn, board, sort_order) values
  ('ssc_voc_9',  'ssc_voc', 'Class 9 (SSC Voc)',  'নবম শ্রেণি (এসএসসি ভোকেশনাল)',  'Bangladesh Technical Education Board', 10),
  ('ssc_voc_10', 'ssc_voc', 'Class 10 (SSC Voc)', 'দশম শ্রেণি (এসএসসি ভোকেশনাল)',  'Bangladesh Technical Education Board', 20),
  ('hsc_bmt_11', 'hsc_bmt', 'Class 11 (HSC BMT)', 'একাদশ শ্রেণি (এইচএসসি বিএমটি)', 'Bangladesh Technical Education Board', 30),
  ('hsc_bmt_12', 'hsc_bmt', 'Class 12 (HSC BMT)', 'দ্বাদশ শ্রেণি (এইচএসসি বিএমটি)', 'Bangladesh Technical Education Board', 40),
  ('degree_ba',  'degree',  'BA',                 'বিএ (পাস)',                        'National University',                  50),
  ('degree_bss', 'degree',  'BSS',                'বিএসএস (পাস)',                     'National University',                  60),
  ('masters_ma', 'masters', 'MA',                 'এমএ',                              'National University',                  70);
alter table class_templates enable row level security;
revoke all on class_templates from public, anon, authenticated;
grant select on class_templates to authenticated;
create policy class_templates_read on class_templates for select to authenticated using (true);

-- ───────────────────────── fee categories ─────────────────────────
-- fee_types.is_active = false is "Archived" in the UI. Names are trimmed, 2-60 chars (the old form already required it).
alter table fee_types
  add column updated_at timestamptz not null default now(),
  add constraint fee_types_name_len check (length(trim(name)) between 2 and 60 and name = trim(name)),
  add constraint fee_types_amount_max check (default_amount <= 10000000 and default_amount = round(default_amount, 2));

-- Default fee per class: admission, class change and promotion (PR 5.2 / 5.6) create a student's assignments from here.
-- Configuration, not ledger: replaced as a set by set_class_fees (audited with before/after).
create table class_fees (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id),
  class_id uuid not null,
  fee_type_id uuid not null,
  amount numeric(12,2) not null check (amount > 0 and amount <= 10000000 and amount = round(amount, 2)),
  updated_at timestamptz not null default now(),
  unique (class_id, fee_type_id),
  foreign key (class_id, institution_id) references classes (id, institution_id),
  foreign key (fee_type_id, institution_id) references fee_types (id, institution_id)
);
create index class_fees_inst_idx on class_fees (institution_id);
create index class_fees_fee_type_idx on class_fees (fee_type_id);
alter table class_fees enable row level security;
revoke all on class_fees from public, anon, authenticated;
grant select on class_fees to authenticated;
create policy class_fees_sel on class_fees for select to authenticated using (is_super_admin() or institution_id = my_institution_id());

-- ───────────────────────── no more direct writes ─────────────────────────
drop policy if exists classes_ins on classes;
drop policy if exists classes_upd on classes;
drop policy if exists fee_types_ins on fee_types;
drop policy if exists fee_types_upd on fee_types;
revoke insert, update on classes, fee_types from authenticated;

-- Class summary (Settings → Classes, PR 5.2 student filters) joins students by class.
create index if not exists students_inst_class_status_name_idx on students (institution_id, class_id, status, full_name);
-- "Is this fee category assigned to anyone?" (billing lock, Settings list) without scanning all assignments.
create index if not exists fee_assignments_fee_type_idx on fee_assignments (fee_type_id);

-- ───────────────────────── helpers ─────────────────────────
create or replace function _my_inst_or_forbid() returns uuid language plpgsql stable security definer set search_path = public as $$
declare v uuid := my_institution_id();
begin
  if v is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return v;
end $$;
revoke all on function _my_inst_or_forbid() from public, anon, authenticated;

create or replace function _class_text(p text, p_required boolean) returns text language plpgsql immutable as $$
declare v text := nullif(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g'), '');
begin
  if v is null then
    if p_required then raise exception 'name_required'; end if;
    return null;
  end if;
  if length(v) > 60 then raise exception 'name_too_long'; end if;
  return v;
end $$;
revoke all on function _class_text(text, boolean) from public, anon, authenticated;

create or replace function _check_amount(p numeric) returns numeric language plpgsql immutable as $$
begin
  if p is null or p <= 0 or p > 10000000 or p <> round(p, 2) then raise exception 'invalid_amount'; end if;
  return p;
end $$;
revoke all on function _check_amount(numeric) from public, anon, authenticated;

-- ───────────────────────── class functions ─────────────────────────
create function create_class(p_name text, p_name_bn text default null, p_level text default null, p_sort_order int default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v_id uuid; v_name text := _class_text(p_name, true); v_bn text := _class_text(p_name_bn, false);
  v_sort int;
begin
  if p_level is not null and p_level not in ('ssc_voc', 'hsc_bmt', 'degree', 'masters') then raise exception 'invalid_level'; end if;
  if exists (select 1 from classes where institution_id = v_inst and lower(name) = lower(v_name)) then raise exception 'duplicate_class'; end if;
  v_sort := coalesce(p_sort_order, (select coalesce(max(sort_order), 0) + 10 from classes where institution_id = v_inst));
  if v_sort not between 0 and 999 then raise exception 'invalid_sort_order'; end if;
  insert into classes (institution_id, name, name_bn, level, sort_order) values (v_inst, v_name, v_bn, p_level, least(v_sort, 999))
  returning id into v_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'class_create', 'class', v_id::text, jsonb_strip_nulls(jsonb_build_object('name', v_name, 'name_bn', v_bn)));
  return v_id;
end $$;

create function update_class(p_id uuid, p_name text, p_name_bn text, p_level text, p_sort_order int)
returns void language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); c classes%rowtype; v_name text := _class_text(p_name, true); v_bn text := _class_text(p_name_bn, false);
  v_changes jsonb := '{}';
begin
  if p_level is not null and p_level not in ('ssc_voc', 'hsc_bmt', 'degree', 'masters') then raise exception 'invalid_level'; end if;
  if p_sort_order is null or p_sort_order not between 0 and 999 then raise exception 'invalid_sort_order'; end if;
  select * into c from classes where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  if exists (select 1 from classes where institution_id = v_inst and id <> p_id and lower(name) = lower(v_name)) then raise exception 'duplicate_class'; end if;
  if c.name is distinct from v_name then v_changes := v_changes || jsonb_build_object('name', jsonb_build_array(c.name, v_name)); end if;
  if c.name_bn is distinct from v_bn then v_changes := v_changes || jsonb_build_object('name_bn', jsonb_build_array(c.name_bn, v_bn)); end if;
  if c.level is distinct from p_level then v_changes := v_changes || jsonb_build_object('level', jsonb_build_array(c.level, p_level)); end if;
  if c.sort_order is distinct from p_sort_order then v_changes := v_changes || jsonb_build_object('sort_order', jsonb_build_array(c.sort_order, p_sort_order)); end if;
  if v_changes = '{}' then return; end if;
  update classes set name = v_name, name_bn = v_bn, level = p_level, sort_order = p_sort_order, updated_at = now() where id = p_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'class_update', 'class', p_id::text, jsonb_build_object('name', v_name, 'changes', v_changes));
end $$;

-- Archive: hidden from new admissions and promotion targets; students, history and dues stay as they are.
create function set_class_archived(p_id uuid, p_archived boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); c classes%rowtype;
begin
  if p_archived is null then raise exception 'invalid_state'; end if;
  select * into c from classes where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  if (c.archived_at is not null) = p_archived then return; end if;
  update classes set archived_at = case when p_archived then now() end, updated_at = now() where id = p_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, case when p_archived then 'class_archive' else 'class_restore' end, 'class', p_id::text,
          jsonb_build_object('name', c.name));
end $$;

-- Adds the picked template classes. Idempotent: a class with the same name (archived or not, any letter case) is skipped.
create function add_classes_from_template(p_keys text[])
returns int language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v_n int; v_names jsonb; v_base int;
begin
  if p_keys is null or cardinality(p_keys) = 0 then raise exception 'nothing_selected'; end if;
  if exists (select 1 from unnest(p_keys) k where k not in (select key from class_templates)) then raise exception 'unknown_template'; end if;
  perform 1 from institutions where id = v_inst for update;  -- two clicks at once must not both pass the "exists" check
  select coalesce(max(sort_order), 0) into v_base from classes where institution_id = v_inst;
  with picked as (
    select t.* from class_templates t
    where t.key = any (p_keys)
      and not exists (select 1 from classes c where c.institution_id = v_inst and lower(c.name) = lower(t.name))
  ), ins as (
    insert into classes (institution_id, name, name_bn, level, sort_order)
    select v_inst, p.name, p.name_bn, p.level, least(v_base + p.sort_order, 999) from picked p
    returning name
  )
  select count(*)::int, coalesce(jsonb_agg(name order by name), '[]') into v_n, v_names from ins;
  if v_n > 0 then
    insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
    values (auth.uid(), v_inst, 'classes_from_template', 'class', null, jsonb_build_object('count', v_n, 'names', v_names));
  end if;
  return v_n;
end $$;

-- Replaces a class's default fees with exactly p_fees = [{"fee_type_id": uuid, "amount": "1000.00"}, ...].
-- Only active fee categories of the same institution; one row per category. Past obligations are never touched:
-- these defaults are read only when a student is admitted, changes class or is promoted (PR 5.2 / 5.6).
create function set_class_fees(p_class uuid, p_fees jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v_before jsonb; v_after jsonb; v_class text; v_ids uuid[]; v_amts numeric[];
begin
  select name into v_class from classes where id = p_class and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  if p_fees is null or jsonb_typeof(p_fees) <> 'array' or jsonb_array_length(p_fees) > 50 then raise exception 'invalid_fees'; end if;
  select coalesce(array_agg((e->>'fee_type_id')::uuid), '{}'), coalesce(array_agg(_check_amount((e->>'amount')::numeric)), '{}')
    into v_ids, v_amts from jsonb_array_elements(p_fees) e;
  if cardinality(v_ids) <> (select count(distinct x) from unnest(v_ids) x) then raise exception 'duplicate_fee_type'; end if;
  if exists (select 1 from unnest(v_ids) x where x is null or not exists
      (select 1 from fee_types f where f.id = x and f.institution_id = v_inst and f.is_active)) then raise exception 'invalid_fee_type'; end if;

  select coalesce(jsonb_object_agg(f.name, cf.amount order by f.name), '{}') into v_before
    from class_fees cf join fee_types f on f.id = cf.fee_type_id where cf.class_id = p_class;
  delete from class_fees cf where cf.class_id = p_class and not (cf.fee_type_id = any (v_ids));
  insert into class_fees (institution_id, class_id, fee_type_id, amount)
  select v_inst, p_class, x.id, x.amount from unnest(v_ids, v_amts) as x(id, amount)
  on conflict (class_id, fee_type_id) do update set amount = excluded.amount, updated_at = now()
    where class_fees.amount is distinct from excluded.amount;
  select coalesce(jsonb_object_agg(f.name, cf.amount order by f.name), '{}') into v_after
    from class_fees cf join fee_types f on f.id = cf.fee_type_id where cf.class_id = p_class;
  if v_before = v_after then return; end if;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'class_fees_set', 'class', p_class::text, jsonb_build_object('name', v_class, 'before', v_before, 'after', v_after));
end $$;

-- ───────────────────────── fee category functions ─────────────────────────
create function create_fee_type(p_name text, p_frequency fee_frequency, p_default_amount numeric)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v_id uuid; v_name text := _class_text(p_name, true);
begin
  if length(v_name) < 2 then raise exception 'name_too_short'; end if;
  if p_frequency is null then raise exception 'invalid_frequency'; end if;
  perform _check_amount(p_default_amount);
  if exists (select 1 from fee_types where institution_id = v_inst and lower(name) = lower(v_name)) then raise exception 'duplicate_fee_type'; end if;
  insert into fee_types (institution_id, name, frequency, default_amount) values (v_inst, v_name, p_frequency, p_default_amount)
  returning id into v_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'fee_type_create', 'fee_type', v_id::text,
          jsonb_build_object('name', v_name, 'frequency', p_frequency, 'amount', p_default_amount));
  return v_id;
end $$;

-- Billing (monthly / one time) can change only while no student has the category assigned: it decides how many
-- obligations an assignment creates. The default amount only pre-fills new assignments; existing ones keep theirs.
create function update_fee_type(p_id uuid, p_name text, p_frequency fee_frequency, p_default_amount numeric)
returns void language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); f fee_types%rowtype; v_name text := _class_text(p_name, true); v_changes jsonb := '{}';
begin
  if length(v_name) < 2 then raise exception 'name_too_short'; end if;
  if p_frequency is null then raise exception 'invalid_frequency'; end if;
  perform _check_amount(p_default_amount);
  select * into f from fee_types where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  if exists (select 1 from fee_types where institution_id = v_inst and id <> p_id and lower(name) = lower(v_name)) then raise exception 'duplicate_fee_type'; end if;
  if f.frequency <> p_frequency and exists (select 1 from fee_assignments where fee_type_id = p_id) then raise exception 'frequency_in_use'; end if;
  if f.name is distinct from v_name then v_changes := v_changes || jsonb_build_object('name', jsonb_build_array(f.name, v_name)); end if;
  if f.frequency is distinct from p_frequency then v_changes := v_changes || jsonb_build_object('frequency', jsonb_build_array(f.frequency, p_frequency)); end if;
  if f.default_amount is distinct from p_default_amount then
    v_changes := v_changes || jsonb_build_object('amount', jsonb_build_array(f.default_amount, p_default_amount));
  end if;
  if v_changes = '{}' then return; end if;
  update fee_types set name = v_name, frequency = p_frequency, default_amount = p_default_amount, updated_at = now() where id = p_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'fee_type_update', 'fee_type', p_id::text, jsonb_build_object('name', v_name, 'changes', v_changes));
end $$;

-- Archive: no new assignments or class defaults with it. Existing assignments and obligations are not touched.
create function set_fee_type_active(p_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); f fee_types%rowtype;
begin
  if p_active is null then raise exception 'invalid_state'; end if;
  select * into f from fee_types where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  if f.is_active = p_active then return; end if;
  update fee_types set is_active = p_active, updated_at = now() where id = p_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, case when p_active then 'fee_type_restore' else 'fee_type_archive' end, 'fee_type', p_id::text,
          jsonb_build_object('name', f.name));
end $$;

-- ───────────────────────── reads ─────────────────────────
-- One row per class: students (active / all) and their outstanding dues, computed in the database (rule 12).
-- security invoker: RLS decides what the caller sees (own institution; the Super Admin reads all, or one with p_inst).
create function class_summary(p_inst uuid default null)
returns table (class_id uuid, active_students int, total_students int, outstanding numeric)
language sql stable security invoker set search_path = public as $$
  select c.id,
         count(s.id) filter (where s.status = 'active')::int,
         count(s.id)::int,
         coalesce(sum(d.outstanding), 0)::numeric(14,2)
    from classes c
    left join students s on s.class_id = c.id and s.institution_id = c.institution_id
    left join v_student_dues d on d.student_id = s.id and d.institution_id = c.institution_id
   where p_inst is null or c.institution_id = p_inst
   group by c.id;
$$;

-- One row per fee category that students have: how many students (any assignment, past or current).
create function fee_type_summary(p_inst uuid default null)
returns table (fee_type_id uuid, students int)
language sql stable security invoker set search_path = public as $$
  select fa.fee_type_id, count(distinct fa.student_id)::int
    from fee_assignments fa
   where p_inst is null or fa.institution_id = p_inst
   group by fa.fee_type_id;
$$;

do $$ declare f text; begin
  foreach f in array array[
    'create_class(text, text, text, int)', 'update_class(uuid, text, text, text, int)', 'set_class_archived(uuid, boolean)',
    'add_classes_from_template(text[])', 'set_class_fees(uuid, jsonb)',
    'create_fee_type(text, fee_frequency, numeric)', 'update_fee_type(uuid, text, fee_frequency, numeric)',
    'set_fee_type_active(uuid, boolean)', 'class_summary(uuid)', 'fee_type_summary(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
