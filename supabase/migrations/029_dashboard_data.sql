-- 029 · PR 5.5: Institution Admin dashboard in one call, and the Super Admin Overview in one call.
--
--   * dashboard_data(p_inst): everything the IA dashboard shows (KPIs, dues by class, top students by dues, recent
--     payments, recent expenses, remittance status), totals in SQL, Asia/Dhaka days (`_today()`).
--   * institution_rows(p_from, p_to): one row per institution for the SA Overview, Institutions list and the overview
--     export. Same figures as before (v_institution_stats + institution_period_totals + pending), but the dues come
--     from ONE pass over the obligations instead of v_institution_stats, which built every student's balance twice
--     per institution (≈ 1.5 s at 10,000 students).
--   * overview_data(...): the SA Overview's five reads (rows, previous period, pending, 12 months, owner's net) in
--     one call (backlog: "overview_data", developer's decision after PR #25).
--
-- Read-only: no table, column, policy or grant on a table changes. Nothing to run alone.
-- Due amount = obligation − confirmed allocations − waivers, counted where > 0 (the same rule as student_overview,
-- dues_list and the Students page; an obligation is never over-allocated, so per obligation = per student).

-- ─────────────────────────── IA dashboard ───────────────────────────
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
    select s.id, s.student_code, s.full_name, s.class_id, s.section, s.status, ob.outstanding, ob.oldest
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
        select jsonb_build_object('id', st.id, 'code', st.student_code, 'name', st.full_name,
               'class', c.name, 'class_bn', c.name_bn, 'section', st.section, 'status', st.status,
               'oldest', to_char(st.oldest, 'YYYY-MM'), 'due', st.outstanding::numeric(14,2)) as t,
               row_number() over (order by st.outstanding desc, st.full_name, st.id) as n
          from st left join classes c on c.id = st.class_id
         where st.outstanding > 0
         order by st.outstanding desc, st.full_name, st.id limit 5) x), '[]'),
    'payments', coalesce((select jsonb_agg(x.t order by x.n) from (
        select jsonb_build_object('id', p.id, 'receipt', p.receipt_no, 'paid_at', p.paid_at, 'amount', p.amount::numeric(14,2),
               'method', p.method, 'student_id', p.student_id, 'name', s.full_name, 'code', s.student_code,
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
revoke all on function dashboard_data(uuid) from public, anon;
grant execute on function dashboard_data(uuid) to authenticated;

-- ─────────────────────────── Super Admin: institution rows ───────────────────────────
-- One row per institution the caller can read (RLS: security invoker), period figures for [p_from, p_to].
create or replace function institution_rows(p_from date, p_to date) returns jsonb
language sql stable security invoker set search_path = public as $$
  -- Per student (as student_overview), then per institution: no per-obligation join and no sort of every obligation.
  with due as (select o.student_id, o.institution_id, sum(o.amount_due) as amt from fee_obligations o group by o.student_id, o.institution_id),
  paid as (
    select o.student_id, sum(a.amount) as amt
      from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
      join fee_obligations o on o.id = a.obligation_id group by o.student_id),
  waived as (select w.student_id, sum(w.amount) as amt from fee_waivers w group by w.student_id),
  dues as materialized (
    select due.institution_id, sum(due.amt) as billed, sum(greatest(x.out, 0)) as outstanding,
           count(*) filter (where x.out > 0) as owing
      from due left join paid on paid.student_id = due.student_id left join waived on waived.student_id = due.student_id
      cross join lateral (select due.amt - coalesce(paid.amt, 0) - coalesce(waived.amt, 0) as out) x
     group by due.institution_id),
  st as materialized (
    select s.institution_id, count(*) as total, count(*) filter (where s.status = 'active') as active
      from students s group by s.institution_id),
  pend as materialized (
    select r.institution_id, sum(r.amount) as amount, count(*) as n
      from remittance_submissions r where r.status = 'pending' group by r.institution_id),
  tt as materialized (select * from institution_period_totals(p_from, p_to))
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'name', i.name, 'name_bn', i.name_bn, 'code', i.code, 'address', i.address, 'status', i.status,
      'created_at', i.created_at,
      'students_total', coalesce(st.total, 0), 'students_active', coalesce(st.active, 0),
      'outstanding', coalesce(dues.outstanding, 0)::numeric(14,2), 'owing', coalesce(dues.owing, 0),
      'billed_total', coalesce(dues.billed, 0)::numeric(14,2),
      'new_students', coalesce(tt.new_students, 0), 'payments_count', coalesce(tt.payments_count, 0),
      'collections', coalesce(tt.collections, 0), 'other_income', coalesce(tt.other_income, 0),
      'expenses', coalesce(tt.expenses, 0), 'approved', coalesce(tt.approved_remittance, 0),
      'pending', coalesce(pend.amount, 0)::numeric(14,2), 'pending_count', coalesce(pend.n, 0))
    order by i.name, i.id), '[]')
    from institutions i
    left join st on st.institution_id = i.id
    left join dues on dues.institution_id = i.id
    left join pend on pend.institution_id = i.id
    left join tt on tt.institution_id = i.id;
$$;
revoke all on function institution_rows(date, date) from public, anon;
grant execute on function institution_rows(date, date) to authenticated;

-- ─────────────────────────── Super Admin Overview ───────────────────────────
-- p_from/p_to: the chosen period; p_prev_from/p_prev_to: the period it is compared with; p_year: the 12 months shown.
create or replace function overview_data(p_from date, p_to date, p_prev_from date, p_prev_to date, p_year int) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
begin
  if not coalesce(is_super_admin(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_year is null or p_year < 2000 or p_year > 2100 then raise exception 'invalid_range'; end if;
  return jsonb_build_object(
    'rows', institution_rows(p_from, p_to),
    'prev_collections', (select coalesce(sum(t.collections), 0)::numeric(14,2) from institution_period_totals(p_prev_from, p_prev_to) t),
    'pending', (select jsonb_build_object('count', count(*), 'total', coalesce(sum(r.amount), 0)::numeric(14,2),
        'oldest', min(r.submitted_at),
        'institution_ids', coalesce(jsonb_agg(distinct r.institution_id), '[]'))
      from remittance_submissions r where r.status = 'pending'),
    'months', (select jsonb_agg(jsonb_build_object('month', to_char(m.m, 'YYYY-MM'),
        'collections', coalesce(s.collections, 0)::numeric(14,2), 'expenses', coalesce(x.expenses, 0)::numeric(14,2),
        'approved', coalesce(a.approved, 0)::numeric(14,2)) order by m.m)
      from generate_series(make_date(p_year, 1, 1), make_date(p_year, 12, 1), interval '1 month') m(m)
      -- Same sums as v_monthly_summary (confirmed payments by Dhaka month; institution-paid expenses), but filtered
      -- to the year first: the view groups every year before the filter (≈ 140 ms at 100,000 payments).
      left join (select date_trunc('month', p.paid_at at time zone 'Asia/Dhaka')::date as month, sum(p.amount) as collections
                   from payments p
                  where p.status = 'confirmed' and p.paid_at >= make_date(p_year, 1, 1)::timestamp at time zone 'Asia/Dhaka'
                    and p.paid_at < make_date(p_year + 1, 1, 1)::timestamp at time zone 'Asia/Dhaka'
                  group by 1) s on s.month = m.m::date
      left join (select date_trunc('month', e.expense_date)::date as month, sum(e.amount) as expenses
                   from expenses e
                  where e.status = 'confirmed' and e.paid_by = 'institution'
                    and e.expense_date between make_date(p_year, 1, 1) and make_date(p_year, 12, 31)
                  group by 1) x on x.month = m.m::date
      left join (select v.month, sum(v.approved) as approved from v_monthly_remittance v
                  where v.month between make_date(p_year, 1, 1) and make_date(p_year, 12, 1) group by v.month) a on a.month = m.m::date),
    'owner_net', coalesce((select jsonb_agg(jsonb_build_object('institution_id', o.institution_id, 'received', o.received,
        'hq_expenses', o.hq_expenses, 'net', o.net)) from owner_net_overview() o), '[]'));
end $$;
revoke all on function overview_data(date, date, date, date, int) from public, anon;
grant execute on function overview_data(date, date, date, date, int) to authenticated;
