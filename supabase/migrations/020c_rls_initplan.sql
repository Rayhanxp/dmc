-- 020c: performance only, no change in who can see what.
--
-- 1. Every SELECT policy called is_super_admin() / my_institution_id() / auth.uid() as a plain function call, so
--    Postgres ran them once PER ROW (each one is a small query of its own). Wrapped in (select …) they become an
--    InitPlan: evaluated once per query. The predicates are exactly the same. Found by the 10k-student load test
--    (supabase/tests/perf/students-10k.mjs): Students list 1.9 s → 36 ms, filters 138 → 9 ms on local Postgres 16.
--    This is Supabase's own advice ("wrap functions in select" in the RLS performance guide).
-- 2. class_summary (Settings → Classes): sums dues and payments once per class instead of going through
--    v_student_dues (one group per obligation). Same result (checked by the DB tests and the load test).
--
-- Safe to run after 020b, in the same run. Rollback: see docs/plans/phase-5-institution.md (5.2 rollback note).

do $$
declare r record;
begin
  for r in select * from (values
      ('audit_logs', 'audit_select'), ('class_fees', 'class_fees_sel'), ('classes', 'classes_sel'), ('expenses', 'exp_sel'),
      ('fee_assignments', 'fee_assignments_sel'), ('fee_obligations', 'ob_sel'), ('fee_types', 'fee_types_sel'),
      ('other_incomes', 'inc_sel'), ('payment_allocations', 'al_sel'), ('payments', 'pay_sel'),
      ('remittance_approvals', 'apr_sel'), ('remittance_reversals', 'reversal_select'), ('remittance_submissions', 'rem_sel'),
      ('student_class_history', 'sch_sel'), ('students', 'students_sel')) as t(tbl, pol)
  loop
    execute format('alter policy %I on %I using ((select is_super_admin()) or institution_id = (select my_institution_id()))', r.pol, r.tbl);
  end loop;
end $$;
alter policy inst_select on institutions using ((select is_super_admin()) or id = (select my_institution_id()));
alter policy prof_select on profiles using (id = (select auth.uid()) or (select is_super_admin()));
alter policy ia_select on institution_admins using (user_id = (select auth.uid()) or (select is_super_admin()));

create or replace function class_summary(p_inst uuid default null)
returns table (class_id uuid, active_students int, total_students int, outstanding numeric)
language sql stable security invoker set search_path = public as $$
  with st as (
    select s.class_id, count(*) filter (where s.status = 'active')::int as active, count(*)::int as total
      from students s where s.class_id is not null and (p_inst is null or s.institution_id = p_inst) group by s.class_id),
  due as (
    select s.class_id, sum(o.amount_due) as amt
      from fee_obligations o join students s on s.id = o.student_id and s.institution_id = o.institution_id
     where s.class_id is not null and (p_inst is null or o.institution_id = p_inst) group by s.class_id),
  paid as (
    select s.class_id, sum(a.amount) as amt
      from payment_allocations a
      join payments p on p.id = a.payment_id and p.status = 'confirmed'
      join fee_obligations o on o.id = a.obligation_id
      join students s on s.id = o.student_id and s.institution_id = o.institution_id
     where s.class_id is not null and (p_inst is null or a.institution_id = p_inst) group by s.class_id)
  select c.id, coalesce(st.active, 0), coalesce(st.total, 0), (coalesce(due.amt, 0) - coalesce(paid.amt, 0))::numeric(14,2)
    from classes c left join st on st.class_id = c.id left join due on due.class_id = c.id left join paid on paid.class_id = c.id
   where p_inst is null or c.institution_id = p_inst;
$$;
