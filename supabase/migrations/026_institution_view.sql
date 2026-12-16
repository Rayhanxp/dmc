-- 026: one read for the Super Admin's institution page (PR 5.3c, read-only institution view).
--
-- Why: the page shows a header (profile + KPIs) on every tab. Built from the existing views it took 4 queries, and the
-- Summary tab 3 more (monthly sums, monthly remittance, admins), which breaks the ≤ 6 queries per page budget (B4).
-- institution_view() returns the same figures in ONE call, by reading existing functions and views: student_overview
-- (student counts, total dues, students who owe: the Students page's own numbers), report_monthly (the 12 months),
-- institution_period_totals (this year), v_institution_financials (held now), v_monthly_remittance. No money logic is
-- copied here. (v_institution_stats gives the same dues but measured ≈ 0.8 s on 6,000 students: it builds every
-- student's balance twice; student_overview does it once. docs/plans/performance-budget.md.)
--
-- Read-only: language sql, stable, SECURITY INVOKER, so RLS decides. The Super Admin sees any institution; an
-- Institution Admin only their own (another institution's id returns null). Writes nothing.
--
-- Run after 025. Nothing here needs to run alone. Safe to run again (create or replace). No applied migration is edited.

create or replace function institution_view(p_inst uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  with d as (
    select (now() at time zone 'Asia/Dhaka')::date as today,
           date_trunc('year', now() at time zone 'Asia/Dhaka')::date as year_start,
           date_trunc('month', now() at time zone 'Asia/Dhaka')::date as this_month
  ),
  i as (select * from institutions where id = p_inst),
  -- Student counts by status and the dues (the Students page's own overview; all time, as of today).
  ov as materialized (select student_overview(p_inst) as o from i),   -- once (it is read five times below)
  -- January → December of this year: collections and expenses (report_monthly, 017) + approved remittance.
  mo as materialized (select r.month, r.collections, r.expenses from i, d, report_monthly(d.year_start, (d.year_start + interval '11 months')::date, p_inst) r
          where r.month is not null)
  select jsonb_build_object(
    'profile', jsonb_build_object('id', i.id, 'name', i.name, 'name_bn', i.name_bn, 'code', i.code, 'address', i.address,
      'phone', i.phone, 'eiin', i.eiin, 'board_college_code', i.board_college_code, 'established_year', i.established_year,
      'status', i.status, 'status_reason', i.status_reason, 'created_at', i.created_at),
    'today', d.today,
    'classes', (select count(*) from classes c where c.institution_id = i.id and c.archived_at is null),
    'admins', coalesce((select jsonb_agg(p.full_name order by p.full_name) from institution_admins ia
      join profiles p on p.id = ia.user_id and p.is_active where ia.institution_id = i.id), '[]'),
    'stats', (select jsonb_build_object(
        'students_total', coalesce((select sum(v::int) from jsonb_each_text(ov.o -> 'counts') x(k, v)), 0),
        'students_active', coalesce((ov.o -> 'counts' ->> 'active')::int, 0),
        'outstanding', (ov.o ->> 'total_due')::numeric, 'owing', (ov.o ->> 'students_with_due')::int,
        'month_collection', coalesce((select collections from mo where mo.month = d.this_month), 0)) from ov),
    -- This calendar year (Asia/Dhaka), 1 January → today.
    'year', (select jsonb_build_object('collections', t.collections, 'payments_count', t.payments_count, 'other_income', t.other_income,
        'expenses', t.expenses, 'approved', t.approved_remittance, 'new_students', t.new_students)
      from institution_period_totals(d.year_start, d.today) t where t.institution_id = i.id),
    -- Money held right now, and submissions waiting for review.
    'finance', (select jsonb_build_object('available', f.available, 'pending', f.pending_remittance)
      from v_institution_financials f where f.institution_id = i.id),
    'pending_count', (select count(*) from remittance_submissions r where r.institution_id = i.id and r.status = 'pending'),
    'months', (select jsonb_agg(jsonb_build_object('month', to_char(mo.month, 'YYYY-MM'),
        'collections', mo.collections, 'expenses', mo.expenses, 'approved', coalesce(mr.approved, 0)) order by mo.month)
      from mo left join v_monthly_remittance mr on mr.institution_id = i.id and mr.month = mo.month)
  )
  from i cross join d;
$$;
revoke all on function institution_view(uuid) from public, anon;
grant execute on function institution_view(uuid) to authenticated;
