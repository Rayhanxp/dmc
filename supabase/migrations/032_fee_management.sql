-- 032: Institution Admin "Fee management" page (/fees) — two READ functions only (plan: docs/plans/phase-6-fee-management.md).
--
-- RUN THIS FILE ALONE (the developer's instruction for 6c; it has no enum value). No new table, no new index, no write
-- function, RLS unchanged. Nothing here moves money or changes a fee: every write on /fees uses the existing audited
-- SECURITY DEFINER functions (create_fee_type, update_fee_type, set_fee_type_active, add_fee_types_from_template,
-- set_class_fees, charge_class_fee). A class default fee still never changes a current student's fee (decision 1 = A).

-- ───────────────────────── fee_overview ─────────────────────────
-- One call for the page header and the matrix extras, for the caller's own institution (Institution Admin only; anyone
-- else gets 'forbidden'). security invoker: RLS decides what is read. "This month" = Asia/Dhaka (_today()).
--   kpi.monthly_categories / one_time_categories : active (not archived) categories; the system Previous balance is not one
--   kpi.monthly_total   : what this month's monthly fees come to for active students (active assignments that cover this
--                         month — the same rows the generator charges), archived categories included (still charged)
--   kpi.different       : active students paying at least one monthly fee this month at an amount different from their
--                         class default for that category (or with no default for it in their class)
--   classes[]           : per NOT archived class: active students, students with a different amount, monthly total
--   fee_types[]         : per category (archived included, for the table): students ever assigned (same as
--                         fee_type_summary, which decides whether billing may change) and active students with it now
--   sections[]          : the active students' sections (≤ 100), for the one-time charge dialog — so /fees needs no extra query
create or replace function fee_overview() returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_inst uuid := my_institution_id();
  v_month date := date_trunc('month', _today())::date;
  v jsonb;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  with cur as materialized (
    -- Active students' assignments that are live this month (monthly) or still to come / this month (one-time).
    select fa.student_id, fa.fee_type_id, fa.amount, ft.frequency, s.class_id
      from fee_assignments fa
      join fee_types ft on ft.id = fa.fee_type_id and ft.frequency <> 'opening_balance'
      join students s on s.id = fa.student_id and s.institution_id = fa.institution_id and s.status = 'active'
     where fa.institution_id = v_inst and fa.is_active
       and ((ft.frequency = 'monthly' and fa.start_month <= v_month and (fa.end_month is null or fa.end_month >= v_month))
         or (ft.frequency = 'one_time' and fa.start_month >= v_month))),
  mon as (
    select c.student_id, c.class_id, c.amount, (cf.amount is distinct from c.amount) as diff
      from cur c left join class_fees cf on cf.class_id = c.class_id and cf.fee_type_id = c.fee_type_id
     where c.frequency = 'monthly'),
  per_student as (
    select student_id, class_id, bool_or(diff) as diff, sum(amount) as total from mon group by student_id, class_id),
  act as (
    select s.class_id, count(*)::int as n from students s
     where s.institution_id = v_inst and s.status = 'active' and s.class_id is not null group by s.class_id),
  cls as (
    select c.id, coalesce(act.n, 0) as active_students,
           (select count(*) from per_student p where p.class_id = c.id and p.diff)::int as different,
           (select coalesce(sum(p.total), 0) from per_student p where p.class_id = c.id) as monthly_total
      from classes c left join act on act.class_id = c.id
     where c.institution_id = v_inst and c.archived_at is null),
  ever as (
    select fa.fee_type_id, count(distinct fa.student_id)::int as n from fee_assignments fa
     where fa.institution_id = v_inst group by fa.fee_type_id),
  now_ as (select fee_type_id, count(distinct student_id)::int as n from cur group by fee_type_id),
  fts as (
    select f.id, coalesce(ever.n, 0) as students, coalesce(now_.n, 0) as active_students
      from fee_types f left join ever on ever.fee_type_id = f.id left join now_ on now_.fee_type_id = f.id
     where f.institution_id = v_inst and f.frequency <> 'opening_balance')
  select jsonb_build_object(
    'month', v_month,
    'kpi', jsonb_build_object(
      'monthly_categories', (select count(*) from fee_types f where f.institution_id = v_inst and f.is_active and f.frequency = 'monthly'),
      'one_time_categories', (select count(*) from fee_types f where f.institution_id = v_inst and f.is_active and f.frequency = 'one_time'),
      'monthly_total', (select coalesce(sum(total), 0) from per_student)::numeric(14,2)::text,
      'different', (select count(*) from per_student where diff)),
    'classes', coalesce((select jsonb_agg(jsonb_build_object('class_id', id, 'active_students', active_students,
                 'different', different, 'monthly_total', monthly_total::numeric(14,2)::text)) from cls), '[]'),
    'fee_types', coalesce((select jsonb_agg(jsonb_build_object('fee_type_id', id, 'students', students,
                 'active_students', active_students)) from fts), '[]'),
    'sections', coalesce((select jsonb_agg(section order by section) from (select distinct s.section from students s
                 where s.institution_id = v_inst and s.status = 'active' and s.section is not null limit 100) y), '[]'))
    into v;
  return v;
end $$;

-- ───────────────────────── class_charge_history ─────────────────────────
-- "Recent charges" on /fees: the institution's own charge_class_fee runs, newest first, from the audit log (written by
-- charge_class_fee, 021). Read only; nothing is recomputed: amounts are what was charged at the time. The category name
-- is as it was then (audit detail); the class name is today's (joined by id; falls back to the logged one).
-- SECURITY DEFINER with an explicit scope (_my_inst_or_forbid: own institution, Institution Admin only), like
-- finance_entries (027), because the name of who charged it is another admin's profile, which RLS hides from the caller.
create or replace function class_charge_history(p_limit int default 25, p_offset int default 0)
returns table (id bigint, created_at timestamptz, class_id uuid, class_name text, class_name_bn text, section text,
               fee_name text, month date, amount numeric, students int, total numeric, actor_name text, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid();
begin
  return query
  select a.id, a.created_at, c.id, coalesce(c.name, a.details->>'name'), c.name_bn, a.details->>'section',
         a.details->>'fee', (a.details->>'month')::date, (a.details->>'amount')::numeric(12,2),
         (a.details->>'students')::int, (a.details->>'total')::numeric(14,2), p.full_name, count(*) over ()
    from audit_logs a
    left join classes c on c.id::text = a.entity_id and c.institution_id = a.institution_id
    left join profiles p on p.id = a.actor_id
   where a.institution_id = v_inst and a.action = 'class_fee_charge'
   order by a.created_at desc, a.id desc
   limit least(greatest(coalesce(p_limit, 25), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
end $$;

revoke all on function fee_overview(), class_charge_history(int, int) from public, anon;
grant execute on function fee_overview(), class_charge_history(int, int) to authenticated;
