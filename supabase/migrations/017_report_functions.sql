-- 017: Reports page (Phase 4c). Read-only: aggregate functions and indexes. No table, no write path, no data change.
-- security invoker + stable everywhere: the caller's RLS applies, so an Institution Admin only ever sums their own rows.
-- Months are Asia/Dhaka calendar months. Voided entries never count. Remittance is not income (never appears here).

-- Indexes for date-range reads (performance rule B3). Until now other_incomes / expenses had no date index at all,
-- and payments only had (institution_id, paid_at) — not usable when the Super Admin reads every institution.
create index if not exists payments_paid_at_idx on payments (paid_at desc);
create index if not exists other_incomes_inst_date_idx on other_incomes (institution_id, income_date);
create index if not exists other_incomes_date_idx on other_incomes (income_date);
create index if not exists expenses_inst_date_idx on expenses (institution_id, expense_date);
create index if not exists expenses_date_idx on expenses (expense_date);
-- Audit log page filters (action, who), newest first. (created_at) and (institution_id, created_at) already exist.
create index if not exists audit_logs_action_created_idx on audit_logs (action, created_at desc);
create index if not exists audit_logs_actor_created_idx on audit_logs (actor_id, created_at desc);

-- Monthly income & expenses for [p_from month, p_to month] (both inclusive), every month present even when empty,
-- plus one TOTAL row (month is null) — so the page never adds money in JavaScript. At most 36 months.
-- p_inst null = every institution the caller may read.
create function report_monthly(p_from date, p_to date, p_inst uuid default null)
returns table (month date, collections numeric, other_income numeric, expenses numeric, net numeric)
language plpgsql stable security invoker set search_path = public as $$
declare
  v_from date := date_trunc('month', p_from)::date;
  v_to date := date_trunc('month', p_to)::date;
  v_last date;
  v_start timestamptz;
  v_end timestamptz;
begin
  if p_from is null or p_to is null or v_from > v_to then raise exception 'invalid_range'; end if;
  if v_to >= (v_from + interval '36 months')::date then raise exception 'range_too_long'; end if;
  v_last := ((v_to + interval '1 month')::date - 1);
  v_start := v_from::timestamp at time zone 'Asia/Dhaka';
  v_end := (v_to + interval '1 month')::timestamp at time zone 'Asia/Dhaka';
  return query
  with m as (select generate_series(v_from, v_to, interval '1 month')::date as mo),
  c as (select date_trunc('month', p.paid_at at time zone 'Asia/Dhaka')::date as mo, sum(p.amount) as s
          from payments p
         where p.status = 'confirmed' and p.paid_at >= v_start and p.paid_at < v_end
           and (p_inst is null or p.institution_id = p_inst)
         group by 1),
  i as (select date_trunc('month', o.income_date)::date as mo, sum(o.amount) as s
          from other_incomes o
         where o.status = 'confirmed' and o.income_date between v_from and v_last
           and (p_inst is null or o.institution_id = p_inst)
         group by 1),
  e as (select date_trunc('month', x.expense_date)::date as mo, sum(x.amount) as s
          from expenses x
         where x.status = 'confirmed' and x.expense_date between v_from and v_last
           and (p_inst is null or x.institution_id = p_inst)
         group by 1),
  r as (select m.mo, coalesce(c.s, 0) as col, coalesce(i.s, 0) as inc, coalesce(e.s, 0) as exp
          from m left join c on c.mo = m.mo left join i on i.mo = m.mo left join e on e.mo = m.mo)
  select r.mo, sum(r.col)::numeric(14,2), sum(r.inc)::numeric(14,2), sum(r.exp)::numeric(14,2),
         (sum(r.col) + sum(r.inc) - sum(r.exp))::numeric(14,2)
    from r
   group by rollup (r.mo)
   order by r.mo nulls last;
end $$;

-- Header numbers of the Collections report for the same months: confirmed count and total, voided count.
create function report_payments_summary(p_from date, p_to date, p_inst uuid default null)
returns table (confirmed_count int, confirmed_total numeric, voided_count int)
language plpgsql stable security invoker set search_path = public as $$
declare
  v_start timestamptz;
  v_end timestamptz;
begin
  if p_from is null or p_to is null or date_trunc('month', p_from) > date_trunc('month', p_to) then raise exception 'invalid_range'; end if;
  v_start := date_trunc('month', p_from)::date::timestamp at time zone 'Asia/Dhaka';
  v_end := (date_trunc('month', p_to)::date + interval '1 month')::timestamp at time zone 'Asia/Dhaka';
  return query
  select (count(*) filter (where p.status = 'confirmed'))::int,
         coalesce(sum(p.amount) filter (where p.status = 'confirmed'), 0)::numeric(14,2),
         (count(*) filter (where p.status = 'voided'))::int
    from payments p
   where p.paid_at >= v_start and p.paid_at < v_end and (p_inst is null or p.institution_id = p_inst);
end $$;

-- Header numbers of the Dues report (current position, no date range): students owing and total outstanding.
create function report_dues_summary(p_inst uuid default null)
returns table (students_owing int, outstanding numeric)
language sql stable security invoker set search_path = public as $$
  select count(*)::int, coalesce(sum(d.outstanding), 0)::numeric(14,2)
    from v_student_dues d
   where d.outstanding > 0 and (p_inst is null or d.institution_id = p_inst);
$$;

revoke all on function report_monthly(date, date, uuid), report_payments_summary(date, date, uuid), report_dues_summary(uuid) from public, anon;
grant execute on function report_monthly(date, date, uuid), report_payments_summary(date, date, uuid), report_dues_summary(uuid) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function report_monthly(date, date, uuid), report_payments_summary(date, date, uuid), report_dues_summary(uuid) to service_role;
  end if;
end $$;
