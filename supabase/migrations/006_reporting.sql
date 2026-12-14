-- Phase 7: reporting views (security_invoker => RLS of the caller applies; no data is copied).
create view v_monthly_summary with (security_invoker = true) as
select institution_id, date_trunc('month', d)::date as month,
       sum(col)::numeric(14,2) as collections, sum(inc)::numeric(14,2) as other_income, sum(exp)::numeric(14,2) as expenses
from (
  select institution_id, (paid_at at time zone 'Asia/Dhaka')::date as d, amount as col, 0::numeric as inc, 0::numeric as exp
    from payments where status = 'confirmed'
  union all
  select institution_id, income_date, 0, amount, 0 from other_incomes where status = 'confirmed'
  union all
  select institution_id, expense_date, 0, 0, amount from expenses where status = 'confirmed'
) t
group by institution_id, date_trunc('month', d)::date;

create view v_student_dues with (security_invoker = true) as
select b.institution_id, b.student_id,
       sum(b.amount_due)::numeric(14,2) as total_due,
       sum(b.amount_paid)::numeric(14,2) as total_paid,
       sum(b.amount_outstanding)::numeric(14,2) as outstanding,
       min(b.period) filter (where b.amount_outstanding > 0) as oldest_unpaid_month
from v_obligation_balances b
group by b.institution_id, b.student_id;

revoke all on v_monthly_summary, v_student_dues from anon, authenticated;
grant select on v_monthly_summary, v_student_dues to authenticated;
