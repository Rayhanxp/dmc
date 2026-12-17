-- 031 · Phase 6b: Super Admin pages — students (all institutions), financial summary, income & expenses (all
-- institutions), admin management. Plan: docs/plans/phase-6-superadmin.md (approved).
--
-- Reads (Super Admin only, every total in SQL):
--   sa_student_list, sa_student_overview, financial_summary, sa_finance_entries, sa_finance_totals, admin_list
-- Writes (the only new ones; sa-readonly.test.mjs lists them deliberately):
--   set_admin_active  — deactivate / reactivate an admin (audited). The last active Super Admin can never be
--                       deactivated, also when two Super Admins try at the same time (row locks).
--   link_super_admin  — service role only, after the app's role check: makes the profile of a newly invited
--                       Super Admin (audited), like link_institution_admin (002) does for Institution Admins.
-- No new table, no enum, no change to RLS. Safe to run in one go.

-- ───────────────────────── helpers ─────────────────────────
create or replace function _require_super_admin() returns void
language plpgsql stable security invoker set search_path = public as $$
begin
  if not coalesce(is_super_admin(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
end $$;
revoke all on function _require_super_admin() from public, anon;
grant execute on function _require_super_admin() to authenticated;

-- ───────────────────────── 1. students, all institutions ─────────────────────────
-- One page. Same per-student balance as student_list (020b/022b/030); plus institution and class names.
-- The guardian phone is matched by the search (≥ 4 digits) but never returned (6b decision: not shown in this list).
-- Order: institution, class, section, roll, name. Dynamic SQL so every call gets a plan for its own filters.
create or replace function sa_student_list(
  p_inst uuid default null, p_class uuid default null, p_status student_status default null, p_q text default null,
  p_dues_only boolean default false, p_limit int default 50, p_offset int default 0
) returns table (id uuid, institution_id uuid, institution_name text, institution_name_bn text, institution_code text,
                 student_code text, full_name text, class_name text, class_name_bn text, section text, roll int,
                 status student_status, outstanding numeric, last_paid_at timestamptz, photo_thumb_path text, total bigint)
language plpgsql stable security invoker set search_path = public as $$
declare
  v_q text := nullif(trim(coalesce(p_q, '')), '');
  v_like text := '%' || replace(replace(replace(coalesce(v_q, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_digits text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
  v_sql text;
begin
  perform _require_super_admin();
  v_sql := 'with f as (
    select s.id, s.institution_id, s.student_code, s.full_name, s.class_id, s.section, s.roll, s.status, s.photo_thumb_path,
           i.name as i_name, i.name_bn as i_name_bn, i.code as i_code, c.name as c_name, c.name_bn as c_name_bn,
           c.sort_order as c_order, count(*) over () as total
      from students s join institutions i on i.id = s.institution_id left join classes c on c.id = s.class_id
     where true'
    || case when p_inst is not null then ' and s.institution_id = $1' else '' end
    || case when p_class is not null then ' and s.class_id = $2' else '' end
    || case when p_status is not null then ' and s.status = $3' else '' end
    || case when v_q is not null then
         ' and (s.full_name ilike $4 or s.student_code ilike $4'
         || case when length(v_digits) >= 4 then ' or s.guardian_phone like $5' else '' end || ')'
       else '' end
    || case when coalesce(p_dues_only, false) then '
       and exists (select 1 from fee_obligations o where o.institution_id = s.institution_id and o.student_id = s.id
                    and o.amount_due > coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id
                                                  and p.status = ''confirmed'' where a.obligation_id = o.id), 0)
                                     + coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0))'
       else '' end
    || '
     order by i.name, i.id, c.sort_order nulls last, c.name, s.section nulls last, s.roll nulls last, s.full_name, s.id
     limit $6 offset $7)
  select f.id, f.institution_id, f.i_name, f.i_name_bn, f.i_code, f.student_code, f.full_name, f.c_name, f.c_name_bn,
         f.section, f.roll, f.status, coalesce(d.outstanding, 0)::numeric(14,2), lp.paid_at, f.photo_thumb_path, f.total
    from f
    left join lateral (
      select sum(b.out) filter (where b.out > 0) as outstanding
        from (select o.amount_due
                     - coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id
                                  and p.status = ''confirmed'' where a.obligation_id = o.id), 0)
                     - coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0) as out
                from fee_obligations o where o.institution_id = f.institution_id and o.student_id = f.id) b) d on true
    left join lateral (select max(p.paid_at) as paid_at from payments p
                        where p.institution_id = f.institution_id and p.student_id = f.id and p.status = ''confirmed'') lp on true
   order by f.i_name, f.institution_id, f.c_order nulls last, f.c_name, f.section nulls last, f.roll nulls last, f.full_name, f.id';
  return query execute v_sql
    using p_inst, p_class, p_status, v_like, '%' || v_digits || '%',
          least(greatest(coalesce(p_limit, 50), 1), 100), greatest(coalesce(p_offset, 0), 0);
end $$;

-- KPIs and tab counts (one institution or all): counts per status, total owed, students owing, institutions with
-- active students. Same balance as student_overview (022b).
create or replace function sa_student_overview(p_inst uuid default null) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare v jsonb;
begin
  perform _require_super_admin();
  with st as (select s.id, s.status, s.institution_id from students s where p_inst is null or s.institution_id = p_inst),
  due as (select o.student_id, sum(o.amount_due) as amt from fee_obligations o
           where p_inst is null or o.institution_id = p_inst group by o.student_id),
  paid as (select o.student_id, sum(a.amount) as amt
             from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
             join fee_obligations o on o.id = a.obligation_id
            where p_inst is null or a.institution_id = p_inst group by o.student_id),
  waived as (select w.student_id, sum(w.amount) as amt from fee_waivers w
              where p_inst is null or w.institution_id = p_inst group by w.student_id),
  bal as materialized (select st.*, coalesce(due.amt, 0) - coalesce(paid.amt, 0) - coalesce(waived.amt, 0) as out
           from st left join due on due.student_id = st.id left join paid on paid.student_id = st.id
           left join waived on waived.student_id = st.id)
  select jsonb_build_object(
    'counts', jsonb_build_object(
       'active', count(*) filter (where status = 'active'), 'inactive', count(*) filter (where status = 'inactive'),
       'graduated', count(*) filter (where status = 'graduated')),
    'total_due', coalesce(sum(out) filter (where out > 0), 0)::numeric(14,2),
    'students_with_due', count(*) filter (where out > 0),
    'institutions', count(distinct institution_id) filter (where status = 'active'))
    into v from bal;
  return v;
end $$;

-- ───────────────────────── 2. financial summary ─────────────────────────
-- Per institution for [p_from, p_to] (Dhaka days): collected, institution-paid expenses, head-office expenses, received
-- (approved remittance, reversed excluded) — same sums as institution_period_totals (027). Plus, as of today (not
-- the period): cash still with the institution (= Available, v_institution_financials) and student dues (as
-- institution_rows, 029). Totals and months in SQL. No owner's net (6a/6b decision).
create or replace function financial_summary(p_from date, p_to date) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_rows jsonb; v_total jsonb; v_months jsonb;
begin
  perform _require_super_admin();
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 3660 then raise exception 'invalid_range'; end if;
  with tt as materialized (select * from institution_period_totals(p_from, p_to)),
  fin as materialized (select f.institution_id, f.available from v_institution_financials f),
  due as (select o.student_id, o.institution_id, sum(o.amount_due) as amt from fee_obligations o group by o.student_id, o.institution_id),
  paid as (select o.student_id, sum(a.amount) as amt
             from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
             join fee_obligations o on o.id = a.obligation_id group by o.student_id),
  waived as (select w.student_id, sum(w.amount) as amt from fee_waivers w group by w.student_id),
  dues as materialized (
    select due.institution_id, sum(greatest(x.out, 0)) as outstanding, count(*) filter (where x.out > 0) as owing
      from due left join paid on paid.student_id = due.student_id left join waived on waived.student_id = due.student_id
      cross join lateral (select due.amt - coalesce(paid.amt, 0) - coalesce(waived.amt, 0) as out) x
     group by due.institution_id),
  r as materialized (
    select i.id, i.name, i.name_bn, i.code, i.status,
           coalesce(tt.collections, 0) as collections, coalesce(tt.expenses, 0) as expenses,
           coalesce(tt.hq_expenses, 0) as hq_expenses, coalesce(tt.approved_remittance, 0) as received,
           coalesce(fin.available, 0) as cash, coalesce(dues.outstanding, 0) as dues, coalesce(dues.owing, 0) as owing
      from institutions i left join tt on tt.institution_id = i.id left join fin on fin.institution_id = i.id
      left join dues on dues.institution_id = i.id)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'name_bn', name_bn, 'code', code, 'status', status,
           'collections', collections::numeric(14,2), 'expenses', expenses::numeric(14,2), 'hq_expenses', hq_expenses::numeric(14,2),
           'received', received::numeric(14,2), 'cash', cash::numeric(14,2), 'dues', dues::numeric(14,2), 'owing', owing)
           order by name, id), '[]'),
         jsonb_build_object('collections', coalesce(sum(collections), 0)::numeric(14,2), 'expenses', coalesce(sum(expenses), 0)::numeric(14,2),
           'hq_expenses', coalesce(sum(hq_expenses), 0)::numeric(14,2), 'received', coalesce(sum(received), 0)::numeric(14,2),
           'cash', coalesce(sum(cash), 0)::numeric(14,2), 'dues', coalesce(sum(dues), 0)::numeric(14,2), 'owing', coalesce(sum(owing), 0))
    into v_rows, v_total from r;
  -- Months only for a range of at least one month and at most 36 (report_monthly's limit).
  if date_trunc('month', p_to) > date_trunc('month', p_from)
     and date_trunc('month', p_to) < date_trunc('month', p_from) + interval '36 months' then
    select jsonb_agg(jsonb_build_object('month', to_char(m.month, 'YYYY-MM'), 'collections', m.collections,
             'expenses', (m.expenses + m.hq_expenses)::numeric(14,2)) order by m.month)
      into v_months from report_monthly(p_from, p_to) m where m.month is not null;
  end if;
  return jsonb_build_object('rows', v_rows, 'total', v_total, 'months', coalesce(v_months, '[]'));
end $$;

-- ───────────────────────── 3. income & expenses, all institutions ─────────────────────────
-- finance_entries (027) without the single-institution requirement. Category: p_category (an institution's own
-- category, with p_inst) or p_category_code (a built-in code, across institutions). Read only.
create or replace function sa_finance_entries(p_inst uuid default null, p_type text default 'all', p_month date default null,
  p_category uuid default null, p_category_code text default null, p_paid_by text default null,
  p_limit int default 25, p_offset int default 0)
returns table (kind text, id uuid, institution_id uuid, institution_code text, entry_date date, category_code text,
  category_name text, note text, paid_by text, amount numeric, status entry_status, recorder_name text, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_from date := date_trunc('month', p_month)::date;
  v_to date := (date_trunc('month', p_month) + interval '1 month')::date - 1;
begin
  perform _require_super_admin();
  if coalesce(p_type, 'all') not in ('all', 'expense', 'income') then raise exception 'invalid_type'; end if;
  if p_paid_by is not null and p_paid_by not in ('institution', 'headquarters') then raise exception 'invalid_paid_by'; end if;
  return query
  with x as (
    select 'expense'::text as kind, e.id, e.institution_id, e.expense_date as d, e.category_id, e.description, e.paid_by,
           e.amount, e.status, e.created_by, e.created_at
      from expenses e
     where coalesce(p_type, 'all') in ('all', 'expense')
       and (p_inst is null or e.institution_id = p_inst)
       and (p_month is null or e.expense_date between v_from and v_to)
       and (p_category is null or e.category_id = p_category)
       and (p_category_code is null or exists (select 1 from finance_categories c where c.id = e.category_id and c.code = p_category_code))
       and (p_paid_by is null or e.paid_by = p_paid_by)
    union all
    select 'income', o.id, o.institution_id, o.income_date, o.category_id, o.description, 'institution', o.amount,
           o.status, o.created_by, o.created_at
      from other_incomes o
     where coalesce(p_type, 'all') in ('all', 'income')
       and (p_inst is null or o.institution_id = p_inst)
       and (p_month is null or o.income_date between v_from and v_to)
       and (p_category is null or o.category_id = p_category)
       and (p_category_code is null or exists (select 1 from finance_categories c where c.id = o.category_id and c.code = p_category_code))
       and (p_paid_by is null or p_paid_by = 'institution')
  ),
  pg as (
    select x.*, count(*) over () as n from x
     order by x.d desc, x.created_at desc, x.id
     limit least(greatest(coalesce(p_limit, 25), 1), 100) offset greatest(coalesce(p_offset, 0), 0)
  )
  select pg.kind, pg.id, pg.institution_id, i.code, pg.d, c.code, c.name, pg.description, pg.paid_by, pg.amount::numeric(14,2),
         pg.status, rp.full_name, pg.n
    from pg
    join institutions i on i.id = pg.institution_id
    join finance_categories c on c.id = pg.category_id
    left join profiles rp on rp.id = pg.created_by
   order by pg.d desc, pg.created_at desc, pg.id;
end $$;

-- The four cards and the tab counts for the same filters (type tab excluded from its own counts). Voided entries are
-- counted in the tabs (they are listed, struck through) but never in the money.
create or replace function sa_finance_totals(p_inst uuid default null, p_month date default null,
  p_category uuid default null, p_category_code text default null, p_paid_by text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_from date := date_trunc('month', p_month)::date;
  v_to date := (date_trunc('month', p_month) + interval '1 month')::date - 1;
  e record; o record;
begin
  perform _require_super_admin();
  if p_paid_by is not null and p_paid_by not in ('institution', 'headquarters') then raise exception 'invalid_paid_by'; end if;
  select count(*) as n,
         coalesce(sum(x.amount) filter (where x.status = 'confirmed' and x.paid_by = 'institution'), 0) as inst_sum,
         count(*) filter (where x.status = 'confirmed' and x.paid_by = 'institution') as inst_n,
         coalesce(sum(x.amount) filter (where x.status = 'confirmed' and x.paid_by = 'headquarters'), 0) as hq_sum,
         count(*) filter (where x.status = 'confirmed' and x.paid_by = 'headquarters') as hq_n
    into e from expenses x
   where (p_inst is null or x.institution_id = p_inst)
     and (p_month is null or x.expense_date between v_from and v_to)
     and (p_category is null or x.category_id = p_category)
     and (p_category_code is null or exists (select 1 from finance_categories c where c.id = x.category_id and c.code = p_category_code))
     and (p_paid_by is null or x.paid_by = p_paid_by);
  select count(*) as n, coalesce(sum(x.amount) filter (where x.status = 'confirmed'), 0) as s,
         count(*) filter (where x.status = 'confirmed') as ok_n
    into o from other_incomes x
   where (p_inst is null or x.institution_id = p_inst)
     and (p_month is null or x.income_date between v_from and v_to)
     and (p_category is null or x.category_id = p_category)
     and (p_category_code is null or exists (select 1 from finance_categories c where c.id = x.category_id and c.code = p_category_code))
     and (p_paid_by is null or p_paid_by = 'institution');
  return jsonb_build_object(
    'institution', e.inst_sum::numeric(14,2), 'institution_count', e.inst_n,
    'hq', e.hq_sum::numeric(14,2), 'hq_count', e.hq_n,
    'income', o.s::numeric(14,2), 'income_count', o.ok_n,
    'total_expenses', (e.inst_sum + e.hq_sum)::numeric(14,2),
    'counts', jsonb_build_object('all', e.n + o.n, 'expense', e.n, 'income', o.n));
end $$;

-- ───────────────────────── 4. admin management ─────────────────────────
-- Why an admin was deactivated (shown in the list). Null when active.
alter table profiles add column if not exists status_reason text check (status_reason is null or length(status_reason) <= 200);

-- Every Institution Admin and Super Admin with email, last sign-in and invite state (auth.users; definer, SA only).
-- p_tab: all | institution | super | inactive. Status: inactive (is_active = false) · invited (no password yet) · active.
create or replace function admin_list(p_tab text default 'all', p_q text default null, p_limit int default 50, p_offset int default 0)
returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare
  v_q text := nullif(trim(coalesce(p_q, '')), '');
  v_like text;
  v_rows jsonb; v_counts jsonb;
begin
  perform _require_super_admin();
  if coalesce(p_tab, 'all') not in ('all', 'institution', 'super', 'inactive') then raise exception 'invalid_tab'; end if;
  v_like := '%' || replace(replace(replace(coalesce(v_q, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  with a as materialized (
    select p.id, p.full_name, p.role, p.is_active, p.password_set_at, p.avatar_thumb_path, p.status_reason,
           u.email::text as email, u.last_sign_in_at, ia.institution_id, i.code as institution_code, i.name as institution_name,
           i.name_bn as institution_name_bn
      from profiles p
      left join auth.users u on u.id = p.id
      left join institution_admins ia on ia.user_id = p.id
      left join institutions i on i.id = ia.institution_id
     where p.role in ('super_admin', 'institution_admin')
       and (v_q is null or p.full_name ilike v_like or u.email::text ilike v_like)),
  t as (select * from a where case coalesce(p_tab, 'all')
                                when 'institution' then role = 'institution_admin' and is_active
                                when 'super' then role = 'super_admin' and is_active
                                when 'inactive' then not is_active
                                else true end),
  pg as (select t.*, count(*) over () as total from t
          order by t.role desc, t.institution_code nulls first, t.full_name, t.id
          limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0))
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'full_name', full_name, 'role', role, 'email', email,
           'institution_id', institution_id, 'institution_code', institution_code, 'institution_name', institution_name,
           'institution_name_bn', institution_name_bn, 'avatar_thumb_path', avatar_thumb_path,
           'status', case when not is_active then 'inactive' when password_set_at is null then 'invited' else 'active' end,
           'status_reason', status_reason, 'last_sign_in_at', last_sign_in_at, 'total', total)
           order by role desc, institution_code nulls first, full_name, id), '[]')
    into v_rows from pg;
  select jsonb_build_object('all', count(*), 'institution', count(*) filter (where role = 'institution_admin' and is_active),
           'super', count(*) filter (where role = 'super_admin' and is_active), 'inactive', count(*) filter (where not is_active))
    into v_counts from profiles p where p.role in ('super_admin', 'institution_admin');
  return jsonb_build_object('rows', v_rows, 'counts', v_counts);
end $$;

-- Deactivate / reactivate an admin. Super Admin only, never oneself. The last active Super Admin cannot be
-- deactivated: every active Super Admin row is locked first (fixed order), so two Super Admins deactivating each
-- other at the same moment cannot both succeed. Audited (admin_deactivate / admin_reactivate). Returns nothing;
-- the app then bans / unbans the user in Supabase Auth (service role) so a deactivated admin cannot sign in at all.
create or replace function set_admin_active(p_user uuid, p_active boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  t profiles%rowtype;
  v_inst uuid;
  v_left int;
begin
  perform _require_super_admin();
  if p_user is null or p_active is null then raise exception 'invalid_input' using errcode = '22023'; end if;
  if p_user = auth.uid() then raise exception 'not_self' using errcode = '22023'; end if;
  if p_reason is not null and length(trim(p_reason)) > 200 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  -- lock every active Super Admin (and the target) in one fixed order: no deadlock, no lost check
  perform 1 from profiles where (role = 'super_admin' and is_active) or id = p_user order by id for update;
  select * into t from profiles where id = p_user;
  if not found or t.role not in ('super_admin', 'institution_admin') then raise exception 'not_an_admin' using errcode = '22023'; end if;
  if t.is_active = p_active then raise exception 'no_change' using errcode = '22023'; end if;
  if not p_active and t.role = 'super_admin' then
    select count(*) into v_left from profiles where role = 'super_admin' and is_active and id <> p_user;
    if v_left < 1 then raise exception 'last_super_admin' using errcode = '22023'; end if;
  end if;
  update profiles set is_active = p_active,
         status_reason = case when p_active then null else nullif(trim(p_reason), '') end
   where id = p_user;
  select institution_id into v_inst from institution_admins where user_id = p_user;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, case when p_active then 'admin_reactivate' else 'admin_deactivate' end, 'profile', p_user::text,
          jsonb_strip_nulls(jsonb_build_object('full_name', t.full_name, 'role', t.role, 'reason', nullif(trim(p_reason), ''))));
end $$;

-- A newly invited Super Admin's profile (service role only; the app checks the caller's role first and passes it as
-- p_actor, which must be an active Super Admin). Audited as invite_admin with role super_admin.
create or replace function link_super_admin(p_user uuid, p_full_name text, p_actor uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = p_actor and role = 'super_admin' and is_active) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_full_name is null or length(trim(p_full_name)) not between 2 and 100 then raise exception 'invalid_name' using errcode = '22023'; end if;
  insert into profiles (id, full_name, role) values (p_user, trim(p_full_name), 'super_admin');
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (p_actor, null, 'invite_admin', 'profile', p_user::text, jsonb_build_object('full_name', trim(p_full_name), 'role', 'super_admin'));
end $$;

-- ───────────────────────── grants ─────────────────────────
revoke all on function sa_student_list(uuid, uuid, student_status, text, boolean, int, int), sa_student_overview(uuid),
  financial_summary(date, date), sa_finance_entries(uuid, text, date, uuid, text, text, int, int),
  sa_finance_totals(uuid, date, uuid, text, text), admin_list(text, text, int, int), set_admin_active(uuid, boolean, text)
  from public, anon;
grant execute on function sa_student_list(uuid, uuid, student_status, text, boolean, int, int), sa_student_overview(uuid),
  financial_summary(date, date), sa_finance_entries(uuid, text, date, uuid, text, text, int, int),
  sa_finance_totals(uuid, date, uuid, text, text), admin_list(text, text, int, int), set_admin_active(uuid, boolean, text)
  to authenticated;
revoke all on function link_super_admin(uuid, text, uuid) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function link_super_admin(uuid, text, uuid) to service_role;
    -- the students CSV reads in pages with the caller's own session; nothing else for the service role
  end if;
end $$;

-- ───────────────────────── indexes ─────────────────────────
-- The all-institutions list and its tab counts filter students by status across institutions.
create index if not exists students_status_idx on students (status);
-- Category filter by built-in code across institutions.
create index if not exists finance_categories_code_idx on finance_categories (code) where code is not null;
