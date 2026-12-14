-- 014: Super Admin overview / institutions list — totals for any date range, monthly approved remittances,
-- and all-time billed fees. Read-only: no table, no write path, no data changes.
-- security invoker everywhere: the caller's RLS applies, so an Institution Admin only ever sees their own row.
-- Days are Asia/Dhaka calendar days.

-- Totals per institution for [p_from, p_to] (both inclusive). Voided entries never count.
-- Remittance counts on the day it was APPROVED (money received), not the day it was sent.
create function institution_period_totals(p_from date, p_to date)
returns table (institution_id uuid, collections numeric, payments_count int, other_income numeric, expenses numeric,
               approved_remittance numeric, new_students int)
language plpgsql stable security invoker set search_path = public as $$
#variable_conflict use_column
declare
  v_start timestamptz;
  v_end timestamptz;
begin
  if p_from is null or p_to is null or p_from > p_to then raise exception 'invalid_range'; end if;
  v_start := p_from::timestamp at time zone 'Asia/Dhaka';          -- 00:00 Dhaka on p_from
  v_end := (p_to + 1)::timestamp at time zone 'Asia/Dhaka';        -- 00:00 Dhaka on the day after p_to
  return query
  select i.id,
    (select coalesce(sum(p.amount), 0) from payments p
      where p.institution_id = i.id and p.status = 'confirmed' and p.paid_at >= v_start and p.paid_at < v_end)::numeric(14,2),
    (select count(*) from payments p
      where p.institution_id = i.id and p.status = 'confirmed' and p.paid_at >= v_start and p.paid_at < v_end)::int,
    (select coalesce(sum(o.amount), 0) from other_incomes o
      where o.institution_id = i.id and o.status = 'confirmed' and o.income_date between p_from and p_to)::numeric(14,2),
    (select coalesce(sum(e.amount), 0) from expenses e
      where e.institution_id = i.id and e.status = 'confirmed' and e.expense_date between p_from and p_to)::numeric(14,2),
    (select coalesce(sum(a.amount), 0) from remittance_approvals a
      where a.institution_id = i.id and a.approved_at >= v_start and a.approved_at < v_end)::numeric(14,2),
    (select count(*) from students s
      where s.institution_id = i.id and s.admitted_on between p_from and p_to)::int
  from institutions i;
end $$;
revoke all on function institution_period_totals(date, date) from public, anon;
grant execute on function institution_period_totals(date, date) to authenticated;

-- Approved remittance per institution per Dhaka month (by approval time).
create view v_monthly_remittance with (security_invoker = true) as
select institution_id, date_trunc('month', approved_at at time zone 'Asia/Dhaka')::date as month,
       sum(amount)::numeric(14,2) as approved
from remittance_approvals
group by institution_id, date_trunc('month', approved_at at time zone 'Asia/Dhaka')::date;
revoke all on v_monthly_remittance from anon, authenticated;
grant select on v_monthly_remittance to authenticated;

-- v_institution_stats: same columns as 009, plus billed_total (all fees ever billed) at the end,
-- so "dues as a share of billed fees" needs no per-student download.
create or replace view v_institution_stats with (security_invoker = true) as
select i.id as institution_id,
  (select count(*) from students s where s.institution_id = i.id)::int as students_total,
  (select count(*) from students s where s.institution_id = i.id and s.status = 'active')::int as students_active,
  (select coalesce(sum(d.outstanding), 0) from v_student_dues d where d.institution_id = i.id)::numeric(14,2) as outstanding_dues,
  (select count(*) from v_student_dues d where d.institution_id = i.id and d.outstanding > 0)::int as students_owing,
  (select coalesce(sum(o.amount_due), 0) from fee_obligations o
     where o.institution_id = i.id and o.period = date_trunc('month', now() at time zone 'Asia/Dhaka')::date)::numeric(14,2) as billed_this_month,
  (select coalesce(sum(p.amount), 0) from payments p
     where p.institution_id = i.id and p.status = 'confirmed'
       and date_trunc('month', p.paid_at at time zone 'Asia/Dhaka') = date_trunc('month', now() at time zone 'Asia/Dhaka'))::numeric(14,2) as month_collection,
  (select coalesce(sum(p.amount), 0) from payments p
     where p.institution_id = i.id and p.status = 'confirmed'
       and (p.paid_at at time zone 'Asia/Dhaka')::date = (now() at time zone 'Asia/Dhaka')::date)::numeric(14,2) as today_collection,
  (select count(*) from payments p
     where p.institution_id = i.id and p.status = 'confirmed'
       and (p.paid_at at time zone 'Asia/Dhaka')::date = (now() at time zone 'Asia/Dhaka')::date)::int as today_payments,
  (select coalesce(sum(o.amount_due), 0) from fee_obligations o where o.institution_id = i.id)::numeric(14,2) as billed_total
from institutions i;
revoke all on v_institution_stats from anon, authenticated;
grant select on v_institution_stats to authenticated;

-- The server role keeps the same read access it has to every other view.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on v_monthly_remittance, v_institution_stats to service_role;
    grant execute on function institution_period_totals(date, date) to service_role;
  end if;
end $$;
