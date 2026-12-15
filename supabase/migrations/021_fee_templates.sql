-- 021: fee-category templates, Bengali fee names, "admission only" categories, and charging a one-time fee to a
--      whole class (plan: docs/plans/phase-5-institution.md §8, PR 5.2b).
--
-- Can run in one go, after 020c. No enum change. Applied migrations are not edited: create_fee_type / update_fee_type
-- get two new parameters, so the old signatures are dropped and replaced; set_student_fee and student_profile are
-- replaced with create or replace. Nothing is created for any institution: templates are suggestions only.
--
-- Rules:
--   * Admission & Registration (admission_only) is charged only at admission (create_student with the class defaults or
--     a picked list) or, by hand, to a student admitted THIS month (Asia/Dhaka). Never on class change (020b already
--     starts only monthly fees there), never by charge_class_fee, never by promotion (PR 5.6 must keep this).
--   * charge_class_fee: active students of one class (+ optional section); one-time, non-admission categories only;
--     month = this month … this month + 11 (never a past month: past obligations are never touched).
--     Idempotent per (student, category, month): a student who already has that row is skipped, whatever its amount.
--     p_confirm = false is a preview and writes nothing. The total is computed here, not in JS.

-- ───────────────────────── fee_types: new columns ─────────────────────────
alter table fee_types
  add column name_bn text,
  add column template_key text,
  add column admission_only boolean not null default false,
  add constraint fee_types_name_bn_len check (name_bn is null or (length(trim(name_bn)) between 1 and 60 and name_bn = trim(name_bn))),
  add constraint fee_types_admission_one_time check (not admission_only or frequency = 'one_time');
create unique index fee_types_inst_template_idx on fee_types (institution_id, template_key) where template_key is not null;

-- Global, read-only list shipped with Kosh (like class_templates). Receipts print `name` (English).
create table fee_type_templates (
  key text primary key,
  name text not null unique,
  name_bn text not null,
  frequency fee_frequency not null,
  admission_only boolean not null default false,
  sort_order int not null,
  check (not admission_only or frequency = 'one_time')
);
insert into fee_type_templates (key, name, name_bn, frequency, admission_only, sort_order) values
  ('admission_registration', 'Admission & Registration Fee', 'ভর্তি ও রেজিস্ট্রেশন ফি', 'one_time', true,  10),
  ('form_fillup',            'Form Fill-up Fee',             'ফরম ফিলআপ ফি',            'one_time', false, 20),
  ('monthly_tuition',        'Monthly Tuition Fee',          'মাসিক বেতন',              'monthly',  false, 30),
  ('exam',                   'Exam Fee',                     'পরীক্ষা ফি',               'one_time', false, 40);
alter table fee_type_templates enable row level security;
revoke all on fee_type_templates from public, anon, authenticated;
grant select on fee_type_templates to authenticated;
create policy fee_type_templates_read on fee_type_templates for select to authenticated using (true);

-- ───────────────────────── fee category functions (replaced) ─────────────────────────
drop function create_fee_type(text, fee_frequency, numeric);
drop function update_fee_type(uuid, text, fee_frequency, numeric);

create function create_fee_type(p_name text, p_frequency fee_frequency, p_default_amount numeric,
  p_name_bn text default null, p_admission_only boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v_id uuid; v_name text := _class_text(p_name, true); v_bn text := _class_text(p_name_bn, false);
  v_adm boolean := coalesce(p_admission_only, false);
begin
  if length(v_name) < 2 then raise exception 'name_too_short'; end if;
  if p_frequency is null then raise exception 'invalid_frequency'; end if;
  if v_adm and p_frequency <> 'one_time' then raise exception 'invalid_admission_only'; end if;
  perform _check_amount(p_default_amount);
  if exists (select 1 from fee_types where institution_id = v_inst and lower(name) = lower(v_name)) then raise exception 'duplicate_fee_type'; end if;
  if v_bn is not null and exists (select 1 from fee_types where institution_id = v_inst and lower(name_bn) = lower(v_bn)) then
    raise exception 'duplicate_fee_type_bn';
  end if;
  insert into fee_types (institution_id, name, name_bn, frequency, default_amount, admission_only)
  values (v_inst, v_name, v_bn, p_frequency, p_default_amount, v_adm)
  returning id into v_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'fee_type_create', 'fee_type', v_id::text, jsonb_strip_nulls(jsonb_build_object('name', v_name, 'name_bn', v_bn,
          'frequency', p_frequency, 'amount', p_default_amount, 'admission_only', case when v_adm then true end)));
  return v_id;
end $$;

-- Billing can change only while no student has the category (019). "Admission only" may change at any time: it only
-- decides where the category can be charged from now on; existing assignments and obligations are not touched.
create function update_fee_type(p_id uuid, p_name text, p_frequency fee_frequency, p_default_amount numeric,
  p_name_bn text default null, p_admission_only boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); f fee_types%rowtype; v_name text := _class_text(p_name, true);
  v_bn text := _class_text(p_name_bn, false); v_adm boolean := coalesce(p_admission_only, false); v_changes jsonb := '{}';
begin
  if length(v_name) < 2 then raise exception 'name_too_short'; end if;
  if p_frequency is null then raise exception 'invalid_frequency'; end if;
  if v_adm and p_frequency <> 'one_time' then raise exception 'invalid_admission_only'; end if;
  perform _check_amount(p_default_amount);
  select * into f from fee_types where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  if exists (select 1 from fee_types where institution_id = v_inst and id <> p_id and lower(name) = lower(v_name)) then raise exception 'duplicate_fee_type'; end if;
  if v_bn is not null and exists (select 1 from fee_types where institution_id = v_inst and id <> p_id and lower(name_bn) = lower(v_bn)) then
    raise exception 'duplicate_fee_type_bn';
  end if;
  if f.frequency <> p_frequency and exists (select 1 from fee_assignments where fee_type_id = p_id) then raise exception 'frequency_in_use'; end if;
  if f.name is distinct from v_name then v_changes := v_changes || jsonb_build_object('name', jsonb_build_array(f.name, v_name)); end if;
  if f.name_bn is distinct from v_bn then v_changes := v_changes || jsonb_build_object('name_bn', jsonb_build_array(f.name_bn, v_bn)); end if;
  if f.frequency is distinct from p_frequency then v_changes := v_changes || jsonb_build_object('frequency', jsonb_build_array(f.frequency, p_frequency)); end if;
  if f.default_amount is distinct from p_default_amount then
    v_changes := v_changes || jsonb_build_object('amount', jsonb_build_array(f.default_amount, p_default_amount));
  end if;
  if f.admission_only is distinct from v_adm then
    v_changes := v_changes || jsonb_build_object('admission_only', jsonb_build_array(f.admission_only, v_adm));
  end if;
  if v_changes = '{}' then return; end if;
  update fee_types set name = v_name, name_bn = v_bn, frequency = p_frequency, default_amount = p_default_amount,
         admission_only = v_adm, updated_at = now() where id = p_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'fee_type_update', 'fee_type', p_id::text, jsonb_build_object('name', v_name, 'changes', v_changes));
end $$;

-- "Add from template": p_items = [{"key": "exam", "amount": "500.00"}, ...]. The admin types each default amount
-- (Kosh never guesses money). Idempotent: a template already added (template_key) or a category with the same English
-- or Bengali name (any letter case, archived or not) is skipped. Returns how many were created.
create function add_fee_types_from_template(p_items jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v_n int; v_names jsonb; v_keys text[]; v_amts numeric[];
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'nothing_selected'; end if;
  if jsonb_array_length(p_items) > 20 then raise exception 'invalid_fees'; end if;
  select array_agg(e->>'key'), array_agg(_check_amount((e->>'amount')::numeric)) into v_keys, v_amts from jsonb_array_elements(p_items) e;
  if exists (select 1 from unnest(v_keys) k where k is null or k not in (select key from fee_type_templates)) then raise exception 'unknown_template'; end if;
  if cardinality(v_keys) <> (select count(distinct k) from unnest(v_keys) k) then raise exception 'unknown_template'; end if;
  perform 1 from institutions where id = v_inst for update;  -- two clicks at once must not both pass the "exists" check
  with picked as (
    select t.*, x.amount from unnest(v_keys, v_amts) as x(key, amount) join fee_type_templates t on t.key = x.key
    where not exists (select 1 from fee_types f where f.institution_id = v_inst
                       and (f.template_key = t.key or lower(f.name) = lower(t.name) or lower(f.name_bn) = lower(t.name_bn)))
  ), ins as (
    insert into fee_types (institution_id, name, name_bn, frequency, default_amount, admission_only, template_key)
    select v_inst, p.name, p.name_bn, p.frequency, p.amount, p.admission_only, p.key from picked p
    returning name
  )
  select count(*)::int, coalesce(jsonb_agg(name order by name), '[]') into v_n, v_names from ins;
  if v_n > 0 then
    insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
    values (auth.uid(), v_inst, 'fee_types_from_template', 'fee_type', null, jsonb_build_object('count', v_n, 'names', v_names));
  end if;
  return v_n;
end $$;

-- ───────────────────────── a student's own fee (replaced: admission-only rule) ─────────────────────────
-- Same as 020b, plus: an admission-only category can be added by hand only to a student admitted in Kosh THIS month
-- (Asia/Dhaka), i.e. a fix right after admission. Later (class change, promotion, a forgotten fee) it is refused.
-- Cancelling a not-yet-charged one stays allowed.
create or replace function set_student_fee(p_id uuid, p_fee_type uuid, p_amount numeric, p_month date default null)
returns date language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := _my_inst_or_forbid(); s students%rowtype; f fee_types%rowtype; v_month date := _this_month();
  v_eff date; v_before numeric; v_a fee_assignments%rowtype;
begin
  select * into s from students where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  if s.status <> 'active' then raise exception 'student_not_active'; end if;
  select * into f from fee_types where id = p_fee_type and institution_id = v_inst;
  if not found then raise exception 'invalid_fee_type'; end if;
  if p_amount is not null then
    perform _check_amount(p_amount);
    if not f.is_active then raise exception 'invalid_fee_type'; end if;
    if f.admission_only and date_trunc('month', s.created_at at time zone 'Asia/Dhaka')::date <> v_month then
      raise exception 'admission_only';
    end if;
  end if;

  if f.frequency = 'monthly' then
    v_eff := (v_month + interval '1 month')::date;
    select amount into v_before from fee_assignments
     where student_id = p_id and fee_type_id = p_fee_type and is_active and start_month <= v_eff and (end_month is null or end_month >= v_eff)
     order by start_month desc limit 1;
    if p_amount is null and v_before is null then raise exception 'not_found'; end if;
    if v_before = p_amount then return v_eff; end if;
    perform _generate(v_month, v_inst, p_id);
    perform _stop_monthly(p_id, p_fee_type, v_month, 'fee_change');
    if p_amount is not null then perform _start_fee(v_inst, p_id, p_fee_type, p_amount, v_eff); end if;
  else
    if p_month is null or p_month <> date_trunc('month', p_month)::date or p_month < v_month then raise exception 'invalid_month'; end if;
    v_eff := p_month;
    select * into v_a from fee_assignments where student_id = p_id and fee_type_id = p_fee_type and start_month = p_month;
    v_before := case when v_a.is_active then v_a.amount end;
    if p_amount is null then
      if v_a.id is null or not v_a.is_active then raise exception 'not_found'; end if;
      if exists (select 1 from fee_obligations where assignment_id = v_a.id) then raise exception 'already_charged'; end if;
      update fee_assignments set is_active = false, ended_reason = 'fee_change', updated_at = now() where id = v_a.id;
    else
      if v_before = p_amount then return v_eff; end if;
      perform _start_fee(v_inst, p_id, p_fee_type, p_amount, p_month);
      if p_month = v_month then perform _generate(v_month, v_inst, p_id); end if;
    end if;
  end if;
  perform _audit(v_inst, 'student_fee_set', p_id, jsonb_build_object('name', s.full_name, 'fee', f.name,
    'before', v_before, 'after', p_amount, 'month', v_eff));
  return v_eff;
end $$;

-- ───────────────────────── one-time fee for a whole class ─────────────────────────
-- p_confirm = false: preview only (nothing is written). p_confirm = true: charge it. Both return the same numbers:
--   students  = active students in the class (+ section)
--   already   = of them, those who already have this category for this month (skipped, amount unchanged)
--   cancelled = of them, those whose row for this month was cancelled on their profile (skipped: the admin decided)
--   new       = students − already − cancelled;  total = new × amount (NUMERIC, here)
--   created   = rows actually created (0 in preview; can be < new if someone else charged them a moment earlier)
-- Money is returned as text ("1950.00"), never a JSON number (rule 3).
-- p_amount null = the class's default for this category (Settings → Classes), else the category default.
create function charge_class_fee(p_class uuid, p_section text, p_fee_type uuid, p_month date, p_amount numeric default null,
  p_confirm boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := _my_inst_or_forbid(); v_month date := _this_month(); f fee_types%rowtype; c classes%rowtype;
  v_section text := _text(p_section, 0, 20, 'section'); v_amount numeric; v_students int; v_already int; v_cancelled int;
  v_created int := 0;
begin
  if p_class is null then raise exception 'invalid_class'; end if;
  select * into c from classes where id = p_class and institution_id = v_inst and archived_at is null;
  if not found then raise exception 'invalid_class'; end if;
  select * into f from fee_types where id = p_fee_type and institution_id = v_inst and is_active;
  if not found then raise exception 'invalid_fee_type'; end if;
  if f.frequency <> 'one_time' then raise exception 'not_one_time'; end if;
  if f.admission_only then raise exception 'admission_only'; end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date
     or p_month < v_month or p_month > (v_month + interval '11 months')::date then
    raise exception 'invalid_month';
  end if;
  v_amount := _check_amount(coalesce(p_amount,
    (select cf.amount from class_fees cf where cf.class_id = p_class and cf.fee_type_id = p_fee_type), f.default_amount));

  if coalesce(p_confirm, false) then
    -- One charge of this class at a time, and no student changes status / class meanwhile (they lock the same rows).
    perform 1 from classes where id = p_class for update;
    perform 1 from students s where s.institution_id = v_inst and s.class_id = p_class and s.status = 'active'
      and (v_section is null or s.section = v_section) for update;
  end if;

  select count(*)::int,
         count(*) filter (where fa.is_active)::int,
         count(*) filter (where fa.id is not null and not fa.is_active)::int
    into v_students, v_already, v_cancelled
    from students s
    left join fee_assignments fa on fa.student_id = s.id and fa.fee_type_id = p_fee_type and fa.start_month = p_month
   where s.institution_id = v_inst and s.class_id = p_class and s.status = 'active'
     and (v_section is null or s.section = v_section);

  if coalesce(p_confirm, false) and v_students - v_already - v_cancelled > 0 then
    with ins as (
      insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month)
      select v_inst, s.id, p_fee_type, v_amount, p_month
        from students s
       where s.institution_id = v_inst and s.class_id = p_class and s.status = 'active'
         and (v_section is null or s.section = v_section)
      on conflict (student_id, fee_type_id, start_month) do nothing
      returning id, student_id
    ), obl as (
      -- Due now when the month is this month (same as _generate; the institution must be active).
      insert into fee_obligations (institution_id, assignment_id, student_id, period, amount_due)
      select v_inst, ins.id, ins.student_id, p_month, v_amount from ins
       where p_month <= v_month and exists (select 1 from institutions i where i.id = v_inst and i.status = 'active')
      on conflict (assignment_id, period) do nothing
      returning 1
    )
    select count(*)::int into v_created from ins;
    if v_created > 0 then
      insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
      values (auth.uid(), v_inst, 'class_fee_charge', 'class', p_class::text, jsonb_strip_nulls(jsonb_build_object(
        'name', c.name, 'section', v_section, 'fee', f.name, 'month', p_month, 'amount', v_amount,
        'students', v_created, 'total', (v_amount * v_created)::numeric(14,2))));
    end if;
  end if;

  return jsonb_build_object('students', v_students, 'already', v_already, 'cancelled', v_cancelled,
    'new', v_students - v_already - v_cancelled, 'amount', v_amount::numeric(12,2)::text,
    'total', (v_amount * (v_students - v_already - v_cancelled))::numeric(14,2)::text, 'month', p_month, 'created', v_created);
end $$;

-- ───────────────────────── profile (replaced: Bengali fee names) ─────────────────────────
create or replace function student_profile(p_id uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'student', to_jsonb(s) || jsonb_build_object('class_name', c.name, 'class_name_bn', c.name_bn, 'class_archived', c.archived_at is not null,
      'admitted_this_month', date_trunc('month', s.created_at at time zone 'Asia/Dhaka')::date = _this_month()),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('id', fa.id, 'fee_type_id', fa.fee_type_id, 'name', ft.name, 'name_bn', ft.name_bn,
        'frequency', ft.frequency, 'admission_only', ft.admission_only,
        'amount', fa.amount, 'start_month', fa.start_month, 'end_month', fa.end_month, 'is_active', fa.is_active, 'ended_reason', fa.ended_reason)
        order by (fa.is_active and (fa.end_month is null or fa.end_month >= _this_month())) desc, ft.name, fa.start_month desc)
      from fee_assignments fa join fee_types ft on ft.id = fa.fee_type_id where fa.student_id = s.id), '[]'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', h.kind, 'from', fc.name, 'from_bn', fc.name_bn, 'to', tc.name, 'to_bn', tc.name_bn,
        'month', h.effective_month, 'reason', h.reason, 'at', h.changed_at) order by h.changed_at desc)
      from (select * from student_class_history where student_id = s.id order by changed_at desc limit 50) h
      left join classes fc on fc.id = h.from_class_id left join classes tc on tc.id = h.to_class_id), '[]'),
    'dues', coalesce((select jsonb_agg(jsonb_build_object('period', b.period, 'name', b.name, 'name_bn', b.name_bn, 'due', b.amount_due, 'paid', b.paid,
        'outstanding', b.amount_due - b.paid) order by b.period desc, b.name)
      from (select o.period, ft.name, ft.name_bn, o.amount_due,
                   (select coalesce(sum(a.amount), 0) from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
                     where a.obligation_id = o.id) as paid
              from fee_obligations o join fee_assignments fa on fa.id = o.assignment_id join fee_types ft on ft.id = fa.fee_type_id
             where o.institution_id = s.institution_id and o.student_id = s.id
             order by o.period desc limit 240) b), '[]'),
    'totals', (select jsonb_build_object('due', coalesce(sum(o.amount_due), 0),
        'paid', coalesce(sum((select coalesce(sum(a.amount), 0) from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
                               where a.obligation_id = o.id)), 0))
      from fee_obligations o where o.institution_id = s.institution_id and o.student_id = s.id),
    'this_month', _this_month()
  )
  from students s left join classes c on c.id = s.class_id
  where s.id = p_id;
$$;

-- Settings reads both template lists in ONE query (keeps the page at ≤ 6 queries, rule 12). security invoker: RLS.
create function school_templates() returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'classes', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'name', name, 'name_bn', name_bn, 'level', level, 'board', board)
      order by sort_order) from class_templates), '[]'),
    'fees', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'name', name, 'name_bn', name_bn, 'frequency', frequency,
      'admission_only', admission_only) order by sort_order) from fee_type_templates), '[]'));
$$;

do $$ declare f text; begin
  foreach f in array array[
    'school_templates()', 'create_fee_type(text, fee_frequency, numeric, text, boolean)', 'update_fee_type(uuid, text, fee_frequency, numeric, text, boolean)',
    'add_fee_types_from_template(jsonb)', 'set_student_fee(uuid, uuid, numeric, date)',
    'charge_class_fee(uuid, text, uuid, date, numeric, boolean)', 'student_profile(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
