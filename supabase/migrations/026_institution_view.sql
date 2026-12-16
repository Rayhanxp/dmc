-- 026: one read for the Super Admin's institution page (PR 5.3c, read-only institution view).
--
-- Why: the page shows a header (profile + KPIs) on every tab. Built from the existing views it took 4 queries, and the
-- Summary tab 3 more (monthly sums, monthly remittance, admins), which breaks the ≤ 6 queries per page budget (B4).
-- institution_view() returns the same figures in ONE call, by reading the SAME views and functions the old page read
-- (v_institution_stats, institution_period_totals, v_institution_financials, v_monthly_summary, v_monthly_remittance):
-- no money logic is copied here.
--
-- Read-only: language sql, stable, SECURITY INVOKER, so RLS decides. The Super Admin sees any institution; an
-- Institution Admin only their own (another institution's id returns null). Writes nothing.
--
-- Run after 025. Nothing here needs to run alone. Safe to run again (create or replace). No applied migration is edited.

create or replace function institution_view(p_inst uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  with d as (
    select (now() at time zone 'Asia/Dhaka')::date as today,
           date_trunc('year', now() at time zone 'Asia/Dhaka')::date as year_start
  )
  select jsonb_build_object(
    'profile', jsonb_build_object('id', i.id, 'name', i.name, 'name_bn', i.name_bn, 'code', i.code, 'address', i.address,
      'phone', i.phone, 'eiin', i.eiin, 'board_college_code', i.board_college_code, 'established_year', i.established_year,
      'status', i.status, 'status_reason', i.status_reason, 'created_at', i.created_at),
    'today', d.today,
    'classes', (select count(*) from classes c where c.institution_id = i.id and c.archived_at is null),
    'admins', coalesce((select jsonb_agg(p.full_name order by p.full_name) from institution_admins ia
      join profiles p on p.id = ia.user_id and p.is_active where ia.institution_id = i.id), '[]'),
    -- All time, as of today.
    'stats', (select jsonb_build_object('students_total', s.students_total, 'students_active', s.students_active,
        'outstanding', s.outstanding_dues, 'owing', s.students_owing, 'billed_total', s.billed_total, 'month_collection', s.month_collection)
      from v_institution_stats s where s.institution_id = i.id),
    -- This calendar year (Asia/Dhaka), 1 January → today.
    'year', (select jsonb_build_object('collections', t.collections, 'payments_count', t.payments_count, 'other_income', t.other_income,
        'expenses', t.expenses, 'approved', t.approved_remittance, 'new_students', t.new_students)
      from institution_period_totals(d.year_start, d.today) t where t.institution_id = i.id),
    -- Money held right now, and submissions waiting for review.
    'finance', (select jsonb_build_object('available', f.available, 'pending', f.pending_remittance)
      from v_institution_financials f where f.institution_id = i.id),
    'pending_count', (select count(*) from remittance_submissions r where r.institution_id = i.id and r.status = 'pending'),
    -- January → December of this year (months not reached yet are zero).
    'months', (select jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'),
        'collections', coalesce(ms.collections, 0), 'expenses', coalesce(ms.expenses, 0), 'approved', coalesce(mr.approved, 0)) order by m)
      from generate_series(d.year_start, d.year_start + interval '11 months', interval '1 month') m
      left join v_monthly_summary ms on ms.institution_id = i.id and ms.month = m::date
      left join v_monthly_remittance mr on mr.institution_id = i.id and mr.month = m::date)
  )
  from institutions i cross join d
  where i.id = p_inst;
$$;
revoke all on function institution_view(uuid) from public, anon;
grant execute on function institution_view(uuid) to authenticated;
