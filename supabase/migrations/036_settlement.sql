-- 036: Owner's monthly settlement statement + remittance month tag (phase 6f; plan: docs/plans/phase-6f-settlement.md).
--
-- 1. Month tag ("which month's income is this for?") = the existing remittance_submissions.period (011).
--    - Stored on every NEW remittance (the form requires it; a caller that sends none gets the month of paid_on, else
--      this month); first day of a month; not after the month of paid_on (no future months).
--    - Immutable once submitted (already enforced by entry_guard, 027). A wrong tag = reverse and resubmit.
--    - Older rows without a tag count as the month of paid_on (else of the submission day, Asia/Dhaka): the stored
--      generated column for_month holds that, so no ledger row value is changed.
--    - NOT binding: the only hard limit stays Available − Pending (submit_remittance / review_remittance, unchanged).
-- 2. submit_remittance: same signature and every earlier check; only the period rules above are new. Institution
--    Admin only, as before; no new money rule.
-- 3. Read functions (security invoker: RLS decides what each caller sees), every total computed here:
--      settlement_statement(inst, from, to)  one institution, ≤ 36 months: cash view + month-tag view
--      settlement_month(month)               Super Admin: every institution for one month
--      remittance_history(...)               one page of remittances with approval / reversal details
--    Invariants (tests): the latest month's closing = Available; remaining_before + Σ remaining = Available.
-- Runs as one file (no enum change). Rollback SQL is at the end.

-- ───────────────────────── month tag: effective month, guard, indexes ─────────────────────────
alter table remittance_submissions add column for_month date generated always as (
  coalesce(period, date_trunc('month', coalesce(paid_on, (submitted_at at time zone 'Asia/Dhaka')::date)::timestamp)::date)
) stored;
create index remittance_inst_for_month_idx on remittance_submissions (institution_id, for_month);
create index remittance_approvals_inst_at_idx on remittance_approvals (institution_id, approved_at);

-- period is already immutable after submit: entry_guard (027) refuses any change to ps_no/period/method/paid_on/reference.

-- ───────────────────────── submit_remittance (018b + the period rules) ─────────────────────────
create or replace function submit_remittance(p_amount numeric, p_note text, p_request_id uuid,
  p_period date default null, p_method payment_method default null, p_paid_on date default null, p_reference text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := my_institution_id(); v_id uuid; v_free numeric; v_n int; v_ref text := nullif(trim(p_reference), '');
  v_today date := (now() at time zone 'Asia/Dhaka')::date; v_period date;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then raise exception 'invalid_amount'; end if;
  if p_paid_on is not null and p_paid_on > v_today then raise exception 'future_date'; end if;
  -- Every new remittance stores a month: the form always sends one (required there); an API caller that sends none
  -- gets the month of paid_on (else this month), which is also the form's default.
  v_period := coalesce(p_period, date_trunc('month', coalesce(p_paid_on, v_today)::timestamp)::date);
  if v_period <> date_trunc('month', v_period::timestamp)::date
     or v_period > date_trunc('month', coalesce(p_paid_on, v_today)::timestamp)::date then
    raise exception 'invalid_period';
  end if;
  perform _lock_institution(v_inst);
  select id into v_id from remittance_submissions where institution_id = v_inst and client_request_id = p_request_id;
  if found then return v_id; end if;
  if v_ref is not null and exists (
    select 1 from remittance_submissions
    where institution_id = v_inst and status not in ('rejected', 'reversed') and reference is not null
      and lower(regexp_replace(reference, '\s', '', 'g')) = lower(regexp_replace(v_ref, '\s', '', 'g'))
  ) then raise exception 'duplicate_reference'; end if;
  select available_to_remit into v_free from _financials(v_inst);
  if p_amount > v_free then raise exception 'insufficient_balance'; end if;
  select count(*) + 1 into v_n from remittance_submissions where institution_id = v_inst;  -- serialised by the lock above
  insert into remittance_submissions (institution_id, amount, note, client_request_id, submitted_by, ps_no, period, method, paid_on, reference)
  values (v_inst, p_amount, nullif(trim(p_note), ''), p_request_id, auth.uid(), 'PS-' || lpad(v_n::text, 4, '0'),
          v_period, p_method, p_paid_on, v_ref)
  returning id into v_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'submit_remittance', 'remittance', v_id::text, jsonb_strip_nulls(jsonb_build_object(
    'amount', p_amount, 'ps_no', 'PS-' || lpad(v_n::text, 4, '0'), 'period', v_period, 'method', p_method,
    'paid_on', p_paid_on, 'reference', v_ref)));
  return v_id;
end $$;

-- ───────────────────────── money events of one or all institutions, by month ─────────────────────────
-- One row per money event before p_end (Asia/Dhaka month start): which month it belongs to and in which column.
-- col/inc/exp: collections, other income, institution-paid expenses (confirmed only, current status).
-- sent: approved and not reversed, in the month of approval. tagged: the same remittances, in their for_month.
-- Head-office expenses are not here: they never touch the institution's cash (same as Available).
create or replace function _settlement_events(p_inst uuid, p_end date)
returns table (institution_id uuid, m date, col numeric, inc numeric, exp numeric, sent numeric, tagged numeric)
language sql stable security invoker set search_path = public as $$
  select p.institution_id, date_trunc('month', (p.paid_at at time zone 'Asia/Dhaka'))::date, p.amount, 0, 0, 0, 0
    from payments p
   where p.status = 'confirmed' and (p_inst is null or p.institution_id = p_inst)
     and p.paid_at < (p_end::timestamp at time zone 'Asia/Dhaka')
  union all
  select o.institution_id, date_trunc('month', o.income_date::timestamp)::date, 0, o.amount, 0, 0, 0
    from other_incomes o
   where o.status = 'confirmed' and (p_inst is null or o.institution_id = p_inst) and o.income_date < p_end
  union all
  select e.institution_id, date_trunc('month', e.expense_date::timestamp)::date, 0, 0, e.amount, 0, 0
    from expenses e
   where e.status = 'confirmed' and e.paid_by = 'institution' and (p_inst is null or e.institution_id = p_inst)
     and e.expense_date < p_end
  union all
  select a.institution_id, date_trunc('month', (a.approved_at at time zone 'Asia/Dhaka'))::date, 0, 0, 0, a.amount, 0
    from remittance_approvals a join remittance_submissions s on s.id = a.submission_id and s.status = 'approved'
   where (p_inst is null or a.institution_id = p_inst) and a.approved_at < (p_end::timestamp at time zone 'Asia/Dhaka')
  union all
  select s.institution_id, s.for_month, 0, 0, 0, 0, s.amount
    from remittance_submissions s join remittance_approvals a on a.submission_id = s.id
   where s.status = 'approved' and (p_inst is null or s.institution_id = p_inst)
     and a.approved_at < (p_end::timestamp at time zone 'Asia/Dhaka')
$$;
revoke all on function _settlement_events(uuid, date) from public, anon;
grant execute on function _settlement_events(uuid, date) to authenticated;  -- security invoker: RLS decides what it sees

-- "Later corrected": per institution × month, how many things changed that month after it ended.
--   voids        a payment / income / institution expense of that month voided after the month ended
--   reversals    a remittance approved in that month, or tagged for it, reversed after the month ended
--   later_tagged a remittance tagged for that month approved after the month ended (it changes "remaining")
create or replace function _settlement_corrections(p_inst uuid, p_from date, p_end date)
returns table (institution_id uuid, m date, voids int, reversals int, later_tagged int)
language sql stable security invoker set search_path = public as $$
  select x.institution_id, x.m, sum(x.v)::int, sum(x.r)::int, sum(x.t)::int from (
    select p.institution_id, date_trunc('month', (p.paid_at at time zone 'Asia/Dhaka'))::date m, 1 v, 0 r, 0 t, p.voided_at at_, 'x' k
      from payments p
     where p.status = 'voided' and (p_inst is null or p.institution_id = p_inst)
       and p.paid_at >= (p_from::timestamp at time zone 'Asia/Dhaka') and p.paid_at < (p_end::timestamp at time zone 'Asia/Dhaka')
    union all
    select o.institution_id, date_trunc('month', o.income_date::timestamp)::date, 1, 0, 0, o.voided_at, 'x'
      from other_incomes o
     where o.status = 'voided' and (p_inst is null or o.institution_id = p_inst) and o.income_date >= p_from and o.income_date < p_end
    union all
    select e.institution_id, date_trunc('month', e.expense_date::timestamp)::date, 1, 0, 0, e.voided_at, 'x'
      from expenses e
     where e.status = 'voided' and e.paid_by = 'institution' and (p_inst is null or e.institution_id = p_inst)
       and e.expense_date >= p_from and e.expense_date < p_end
    union all
    select a.institution_id, date_trunc('month', (a.approved_at at time zone 'Asia/Dhaka'))::date, 0, 1, 0, r.reversed_at, 'x'
      from remittance_reversals r join remittance_approvals a on a.submission_id = r.submission_id
     where (p_inst is null or r.institution_id = p_inst)
    union all
    select s.institution_id, s.for_month, 0, 1, 0, r.reversed_at, 'x'
      from remittance_reversals r join remittance_submissions s on s.id = r.submission_id
      join remittance_approvals a on a.submission_id = r.submission_id
     where (p_inst is null or r.institution_id = p_inst)
       and s.for_month <> date_trunc('month', (a.approved_at at time zone 'Asia/Dhaka'))::date  -- counted once
    union all
    select s.institution_id, s.for_month, 0, 0, 1, a.approved_at, 'x'
      from remittance_submissions s join remittance_approvals a on a.submission_id = s.id
     where s.status in ('approved', 'reversed') and (p_inst is null or s.institution_id = p_inst)
  ) x
  where x.m >= p_from and x.m < p_end
    and x.at_ >= ((x.m + interval '1 month')::timestamp at time zone 'Asia/Dhaka')
  group by x.institution_id, x.m
$$;
revoke all on function _settlement_corrections(uuid, date, date) from public, anon;
grant execute on function _settlement_corrections(uuid, date, date) to authenticated;  -- security invoker

-- ───────────────────────── settlement_statement: one institution, ≤ 36 months ─────────────────────────
create or replace function settlement_statement(p_inst uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_from date := date_trunc('month', p_from::timestamp)::date;
  v_to date := date_trunc('month', p_to::timestamp)::date;
  v_end date; v_open numeric; v_rem_before numeric; v_months jsonb; v_totals jsonb; v_avail numeric; v_pending numeric;
begin
  if p_inst is null or p_from is null or p_to is null or v_from > v_to or v_to >= v_from + interval '36 months' then
    raise exception 'invalid_range';
  end if;
  if not (coalesce(is_super_admin(), false) or p_inst is not distinct from my_institution_id() and my_institution_id() is not null) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_end := (v_to + interval '1 month')::date;

  with ev as materialized (select e.m, e.col, e.inc, e.exp, e.sent, e.tagged from _settlement_events(p_inst, v_end) e),
  pre as (select coalesce(sum(col + inc - exp - sent), 0) open_, coalesce(sum(col + inc - exp - tagged), 0) rem
            from ev where m < v_from),
  mo as (select gs::date m from generate_series(v_from::timestamp, v_to::timestamp, interval '1 month') gs),
  agg as (select m, sum(col) col, sum(inc) inc, sum(exp) exp, sum(sent) sent, sum(tagged) tagged
            from ev where m >= v_from group by m),
  pend as (select s.for_month m, sum(s.amount) amt from remittance_submissions s
            where s.institution_id = p_inst and s.status = 'pending' and s.for_month >= v_from and s.for_month < v_end
            group by s.for_month),
  cor as (select c.m, c.voids, c.reversals, c.later_tagged from _settlement_corrections(p_inst, v_from, v_end) c),
  r as (
    select mo.m, coalesce(agg.col, 0) col, coalesce(agg.inc, 0) inc, coalesce(agg.exp, 0) exp,
           coalesce(agg.sent, 0) sent, coalesce(agg.tagged, 0) tagged, coalesce(pend.amt, 0) pending_tagged,
           coalesce(cor.voids, 0) voids, coalesce(cor.reversals, 0) reversals, coalesce(cor.later_tagged, 0) later_tagged
      from mo left join agg on agg.m = mo.m left join pend on pend.m = mo.m left join cor on cor.m = mo.m),
  w as (
    select r.*, col + inc - exp net,
           (select open_ from pre) + sum(col + inc - exp - sent) over (order by m rows unbounded preceding) closing
      from r)
  select (select open_ from pre), (select rem from pre), jsonb_agg(jsonb_build_object(
           'month', to_char(m, 'YYYY-MM'),
           'opening', (closing - (net - sent))::numeric(14,2)::text,
           'collections', col::numeric(14,2)::text, 'other_income', inc::numeric(14,2)::text,
           'income', (col + inc)::numeric(14,2)::text, 'expenses', exp::numeric(14,2)::text, 'net', net::numeric(14,2)::text,
           'sent', sent::numeric(14,2)::text, 'closing', closing::numeric(14,2)::text,
           'tagged', tagged::numeric(14,2)::text, 'remaining', (net - tagged)::numeric(14,2)::text,
           'pending_tagged', pending_tagged::numeric(14,2)::text,
           'voids', voids, 'reversals', reversals, 'later_tagged', later_tagged) order by m),
         jsonb_build_object('collections', sum(col)::numeric(14,2)::text, 'other_income', sum(inc)::numeric(14,2)::text,
           'income', sum(col + inc)::numeric(14,2)::text, 'expenses', sum(exp)::numeric(14,2)::text,
           'net', sum(net)::numeric(14,2)::text, 'sent', sum(sent)::numeric(14,2)::text, 'tagged', sum(tagged)::numeric(14,2)::text,
           'remaining', sum(net - tagged)::numeric(14,2)::text, 'pending_tagged', sum(pending_tagged)::numeric(14,2)::text)
    into v_open, v_rem_before, v_months, v_totals from w;

  select f.available, f.pending_remittance into v_avail, v_pending from v_institution_financials f where f.institution_id = p_inst;
  return jsonb_build_object(
    'from', to_char(v_from, 'YYYY-MM'), 'to', to_char(v_to, 'YYYY-MM'),
    'opening', v_open::numeric(14,2)::text, 'remaining_before', v_rem_before::numeric(14,2)::text,
    'months', coalesce(v_months, '[]'::jsonb), 'totals', v_totals,
    'available', coalesce(v_avail, 0)::numeric(14,2)::text, 'pending', coalesce(v_pending, 0)::numeric(14,2)::text,
    'can_remit', (coalesce(v_avail, 0) - coalesce(v_pending, 0))::numeric(14,2)::text);
end $$;
revoke all on function settlement_statement(uuid, date, date) from public, anon;
grant execute on function settlement_statement(uuid, date, date) to authenticated;

-- ───────────────────────── settlement_month: every institution, one month (Super Admin) ─────────────────────────
-- No owner's net, no head-office expenses (decision for this view).
create or replace function settlement_month(p_month date) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare v_m date := date_trunc('month', p_month::timestamp)::date; v_end date; v_rows jsonb; v_total jsonb;
begin
  perform _require_super_admin();
  if p_month is null or v_m < date '2000-01-01' or v_m >= date '2100-01-01' then raise exception 'invalid_range'; end if;
  v_end := (v_m + interval '1 month')::date;
  with ev as materialized (select * from _settlement_events(null, v_end)),
  agg as (
    select e.institution_id,
           sum(case when e.m < v_m then e.col + e.inc - e.exp - e.sent else 0 end) opening,
           sum(case when e.m < v_m then e.col + e.inc - e.exp - e.tagged else 0 end) rem_before,
           sum(case when e.m = v_m then e.col else 0 end) col, sum(case when e.m = v_m then e.inc else 0 end) inc,
           sum(case when e.m = v_m then e.exp else 0 end) exp, sum(case when e.m = v_m then e.sent else 0 end) sent,
           sum(case when e.m = v_m then e.tagged else 0 end) tagged
      from ev e group by e.institution_id),
  pend as (select s.institution_id, sum(s.amount) amt, sum(s.amount) filter (where s.for_month = v_m) amt_m
             from remittance_submissions s where s.status = 'pending' group by s.institution_id),
  cor as (select * from _settlement_corrections(null, v_m, v_end)),
  r as (
    select i.id, i.name, i.name_bn, i.code, i.status,
           coalesce(a.opening, 0) opening, coalesce(a.col, 0) + coalesce(a.inc, 0) income, coalesce(a.exp, 0) exp,
           coalesce(a.col, 0) + coalesce(a.inc, 0) - coalesce(a.exp, 0) net, coalesce(a.sent, 0) sent,
           coalesce(a.tagged, 0) tagged, coalesce(a.rem_before, 0) rem_before,
           coalesce(p.amt, 0) pending, coalesce(p.amt_m, 0) pending_tagged,
           coalesce(c.voids, 0) + coalesce(c.reversals, 0) + coalesce(c.later_tagged, 0) corrections
      from institutions i left join agg a on a.institution_id = i.id left join pend p on p.institution_id = i.id
      left join cor c on c.institution_id = i.id)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'name_bn', name_bn, 'code', code, 'status', status,
           'opening', opening::numeric(14,2)::text, 'income', income::numeric(14,2)::text, 'expenses', exp::numeric(14,2)::text,
           'net', net::numeric(14,2)::text, 'sent', sent::numeric(14,2)::text,
           'closing', (opening + net - sent)::numeric(14,2)::text,
           'tagged', tagged::numeric(14,2)::text, 'remaining', (net - tagged)::numeric(14,2)::text,
           'remaining_before', rem_before::numeric(14,2)::text,
           'pending', pending::numeric(14,2)::text, 'pending_tagged', pending_tagged::numeric(14,2)::text,
           'corrections', corrections) order by code, id), '[]'::jsonb),
         jsonb_build_object('opening', coalesce(sum(opening), 0)::numeric(14,2)::text, 'income', coalesce(sum(income), 0)::numeric(14,2)::text,
           'expenses', coalesce(sum(exp), 0)::numeric(14,2)::text, 'net', coalesce(sum(net), 0)::numeric(14,2)::text,
           'sent', coalesce(sum(sent), 0)::numeric(14,2)::text, 'closing', coalesce(sum(opening + net - sent), 0)::numeric(14,2)::text,
           'tagged', coalesce(sum(tagged), 0)::numeric(14,2)::text, 'remaining', coalesce(sum(net - tagged), 0)::numeric(14,2)::text,
           'pending', coalesce(sum(pending), 0)::numeric(14,2)::text)
    into v_rows, v_total from r;
  return jsonb_build_object('month', to_char(v_m, 'YYYY-MM'), 'rows', v_rows, 'total', v_total);
end $$;
revoke all on function settlement_month(date) from public, anon;
grant execute on function settlement_month(date) to authenticated;

-- ───────────────────────── remittance_history: one page ─────────────────────────
-- p_inst null = every institution the caller can see (RLS). p_month + p_by: 'for' = the month tag (for_month),
-- 'approved' = the month of approval. p_status: all | pending | approved | rejected | reversed.
-- total_amount = the sum of the filtered rows that count (approved, not reversed).
create or replace function remittance_history(p_inst uuid default null, p_month date default null, p_by text default 'for',
  p_status text default 'all', p_limit int default 25, p_offset int default 0) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare v_m date := date_trunc('month', p_month::timestamp)::date; v_rows jsonb; v_count int; v_sum numeric;
begin
  if p_by not in ('for', 'approved') or p_status not in ('all', 'pending', 'approved', 'rejected', 'reversed')
     or p_limit is null or p_limit < 1 or p_limit > 100 or p_offset is null or p_offset < 0 then
    raise exception 'invalid_filter';
  end if;
  with f as materialized (
    select s.*, a.approved_at, rv.reversed_at, rv.reason reversal_reason
      from remittance_submissions s
      left join remittance_approvals a on a.submission_id = s.id
      left join remittance_reversals rv on rv.submission_id = s.id
     where (p_inst is null or s.institution_id = p_inst)
       and (p_status = 'all' or s.status::text = p_status)
       and (v_m is null
            or (p_by = 'for' and s.for_month = v_m)
            or (p_by = 'approved' and a.approved_at >= (v_m::timestamp at time zone 'Asia/Dhaka')
                                  and a.approved_at < ((v_m + interval '1 month')::timestamp at time zone 'Asia/Dhaka')))),
  pg as (select f.* from f order by coalesce(f.approved_at, f.submitted_at) desc, f.id limit p_limit offset p_offset)
  select (select count(*)::int from f), (select coalesce(sum(amount) filter (where status = 'approved'), 0) from f),
         coalesce((select jsonb_agg(jsonb_build_object(
           'id', pg.id, 'ps_no', pg.ps_no, 'institution_id', pg.institution_id,
           'inst_code', i.code, 'inst_name', i.name, 'inst_name_bn', i.name_bn,
           'amount', pg.amount::numeric(14,2)::text, 'for_month', to_char(pg.for_month, 'YYYY-MM'), 'tagged', pg.period is not null,
           'method', pg.method, 'reference', pg.reference, 'paid_on', pg.paid_on, 'note', pg.note, 'status', pg.status,
           'submitted_at', pg.submitted_at, 'approved_at', pg.approved_at, 'review_note', pg.review_note,
           'reversed_at', pg.reversed_at, 'reversal_reason', pg.reversal_reason)
           order by coalesce(pg.approved_at, pg.submitted_at) desc, pg.id)
           from pg join institutions i on i.id = pg.institution_id), '[]'::jsonb)
    into v_count, v_sum, v_rows;
  return jsonb_build_object('rows', v_rows, 'count', v_count, 'total_amount', v_sum::numeric(14,2)::text);
end $$;
revoke all on function remittance_history(uuid, date, text, text, int, int) from public, anon;
grant execute on function remittance_history(uuid, date, text, text, int, int) to authenticated;

-- ───────────────────────── review panel: the month tag ─────────────────────────
-- remittance_review_info (018b) + tag_month: the statement row of the month this remittance is for (net, tagged,
-- remaining, pending_tagged), so the Super Admin sees "for December: remaining so far" without one more query on the
-- payments page (rule 12: ≤ 6). Same rows, same access (security invoker; settlement_statement checks again).
drop function if exists remittance_review_info(uuid);
create function remittance_review_info(p_id uuid)
returns table (available numeric, received_total numeric, reference_uses int, submitter_name text, free_at_approval numeric,
               approved_at timestamptz, reversed_at timestamptz, reversed_by_name text, reversal_reason text,
               tag_month jsonb)
language sql stable security invoker set search_path = public as $$
  select
    coalesce(f.available, 0)::numeric(14,2),
    (select coalesce(sum(r.amount), 0)::numeric(14,2) from remittance_submissions r where r.status = 'approved'),
    case when s.reference is null then 0 else (
      select count(*)::int from remittance_submissions o
      where o.institution_id = s.institution_id and o.id <> s.id and o.reference is not null and o.status <> 'reversed'
        and lower(regexp_replace(o.reference, '\s', '', 'g')) = lower(regexp_replace(s.reference, '\s', '', 'g'))) end,
    p.full_name,
    (coalesce(f.available, 0) - (coalesce(f.pending_remittance, 0) - case when s.status = 'pending' then s.amount else 0 end))::numeric(14,2),
    a.approved_at,
    rv.reversed_at,
    rp.full_name,
    rv.reason,
    settlement_statement(s.institution_id, s.for_month, s.for_month) -> 'months' -> 0
  from remittance_submissions s
  left join v_institution_financials f on f.institution_id = s.institution_id
  left join profiles p on p.id = s.submitted_by
  left join remittance_approvals a on a.submission_id = s.id
  left join remittance_reversals rv on rv.submission_id = s.id
  left join profiles rp on rp.id = rv.reversed_by
  where s.id = p_id;
$$;

revoke all on function remittance_review_info(uuid) from public, anon;
grant execute on function remittance_review_info(uuid) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function remittance_review_info(uuid) to service_role;
  end if;
end $$;

-- ───────────────────────── rollback (schema only; run by hand if ever needed) ─────────────────────────
-- drop function if exists remittance_history(uuid, date, text, text, int, int);
-- drop function if exists settlement_month(date);
-- drop function if exists settlement_statement(uuid, date, date);
-- drop function if exists _settlement_corrections(uuid, date, date);
-- drop function if exists _settlement_events(uuid, date);
-- drop index if exists remittance_approvals_inst_at_idx;
-- drop index if exists remittance_inst_for_month_idx;
-- alter table remittance_submissions drop column if exists for_month;
-- then run submit_remittance and remittance_review_info (section 7) from 018b_remittance_reversal.sql again
-- (period optional again; review info without tag_month). Run the review_info part BEFORE dropping settlement_statement.
