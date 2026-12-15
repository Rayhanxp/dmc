-- 018b: reverse a mistaken remittance approval (plan: docs/plans/remittance-reversal.md, option A).
--
-- RUN ONLY AFTER 018a_remittance_reversed_status.sql HAS FINISHED (separate run): this file uses the new 'reversed' value.
--
-- Option A: a mistaken approval means the money never arrived. The submission's status becomes 'reversed', so it stops
-- counting everywhere (Available, received totals, period totals, monthly charts). Nothing is deleted: the approval
-- row stays in remittance_approvals, a reversal row records who/when/why, and the audit log keeps the history.
-- Reversing RAISES the institution's Available by the amount (the money is still at the institution), so no balance
-- check is needed. Same lock order as every other money function: institution row first, then the submission row.
-- Migrations 005/011/014/015/016 are applied and not edited; what changes is replaced here.

-- 1. Guard: a reviewed submission stays final, except exactly one more move: approved -> reversed (review fields kept).
--    Other tables' branches are unchanged from 005.
create or replace function entry_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'ledger rows cannot be deleted'; end if;
  if tg_table_name in ('other_incomes', 'expenses') then
    if old.status = 'voided' then raise exception 'voided entry is final'; end if;
    if new.amount <> old.amount or new.institution_id <> old.institution_id or new.client_request_id <> old.client_request_id
       or new.created_by <> old.created_by then raise exception 'entry fields are immutable'; end if;
  elsif tg_table_name = 'remittance_submissions' then
    if old.status = 'approved' and new.status = 'reversed' then
      if (new.reviewed_by, new.reviewed_at, new.review_note) is distinct from (old.reviewed_by, old.reviewed_at, old.review_note) then
        raise exception 'review fields are immutable';
      end if;
    elsif old.status <> 'pending' then raise exception 'reviewed submission is final';
    elsif new.status = 'reversed' then raise exception 'only an approved submission can be reversed';
    end if;
    if new.amount <> old.amount or new.institution_id <> old.institution_id or new.client_request_id <> old.client_request_id
       or new.submitted_by <> old.submitted_by then raise exception 'submission fields are immutable'; end if;
  else
    raise exception '% rows are immutable', tg_table_name;
  end if;
  return new;
end $$;

-- 2. A reversed submission frees its reference (like a rejected one), so a correct resubmission can reuse it.
drop index if exists rem_reference_active_key;
create unique index rem_reference_active_key on remittance_submissions
  (institution_id, lower(regexp_replace(reference, '\s', '', 'g')))
  where reference is not null and status not in ('rejected', 'reversed');

-- 2b. submit_remittance (011) checks duplicate references itself; same body and signature, reversed now frees one too.
create or replace function submit_remittance(p_amount numeric, p_note text, p_request_id uuid,
  p_period date default null, p_method payment_method default null, p_paid_on date default null, p_reference text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := my_institution_id(); v_id uuid; v_free numeric; v_n int; v_ref text := nullif(trim(p_reference), '');
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then raise exception 'invalid_amount'; end if;
  if p_period is not null and (p_period <> date_trunc('month', p_period)::date or p_period > date_trunc('month', v_today)::date) then
    raise exception 'invalid_period';
  end if;
  if p_paid_on is not null and p_paid_on > v_today then raise exception 'future_date'; end if;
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
          p_period, p_method, p_paid_on, v_ref)
  returning id into v_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'submit_remittance', 'remittance', v_id::text, jsonb_strip_nulls(jsonb_build_object(
    'amount', p_amount, 'ps_no', 'PS-' || lpad(v_n::text, 4, '0'), 'period', p_period, 'method', p_method,
    'paid_on', p_paid_on, 'reference', v_ref)));
  return v_id;
end $$;

-- 3. Reversal records (ledger: insert only through reverse_remittance, never updated or deleted).
create table remittance_reversals (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique,                 -- one reversal per submission, enforced
  institution_id uuid not null,
  amount numeric(12,2) not null check (amount > 0),
  reason text not null check (length(trim(reason)) >= 10),
  reversed_by uuid not null references profiles(id),
  reversed_at timestamptz not null default now(),
  client_request_id uuid not null,
  unique (institution_id, client_request_id),
  foreign key (submission_id, institution_id) references remittance_submissions (id, institution_id)
);
create index remittance_reversals_inst_idx on remittance_reversals (institution_id, reversed_at desc);
create trigger rev_guard before update or delete on remittance_reversals for each row execute function entry_guard();
create trigger remittance_reversals_no_truncate before truncate on remittance_reversals for each statement execute function block_truncate();

alter table remittance_reversals enable row level security;
revoke all on remittance_reversals from public, anon, authenticated;
grant select on remittance_reversals to authenticated;
create policy reversal_select on remittance_reversals for select to authenticated
  using (is_super_admin() or institution_id = my_institution_id());
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on remittance_reversals from service_role;
    grant select on remittance_reversals to service_role;
  end if;
end $$;

-- 4. The only write path. p_ps_no must be typed by the Super Admin and is checked here too, not only in the UI.
--    Retrying with the same p_request_id returns the first reversal and writes nothing.
create function reverse_remittance(p_id uuid, p_reason text, p_ps_no text, p_request_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_sub remittance_submissions%rowtype;
  v_inst uuid;
  v_prev remittance_reversals%rowtype;
  v_approved_at timestamptz;
  v_id uuid;
begin
  if not is_super_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_request_id is null then raise exception 'request_id_required'; end if;
  select institution_id into v_inst from remittance_submissions where id = p_id;  -- institution_id is immutable
  if not found then raise exception 'submission_not_found'; end if;
  perform _lock_institution(v_inst);
  select * into v_sub from remittance_submissions where id = p_id for update;

  select * into v_prev from remittance_reversals where institution_id = v_inst and client_request_id = p_request_id;
  if found then
    if v_prev.submission_id = p_id then return v_prev.id; end if;
    raise exception 'duplicate_request';
  end if;

  if v_sub.status = 'reversed' then raise exception 'already_reversed'; end if;
  if v_sub.status <> 'approved' then raise exception 'not_approved'; end if;
  if v_sub.ps_no is null or upper(trim(coalesce(p_ps_no, ''))) <> upper(v_sub.ps_no) then raise exception 'ps_mismatch'; end if;
  if length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'reason_required'; end if;

  select approved_at into v_approved_at from remittance_approvals where submission_id = p_id;
  update remittance_submissions set status = 'reversed' where id = p_id;
  insert into remittance_reversals (submission_id, institution_id, amount, reason, reversed_by, client_request_id)
  values (p_id, v_inst, v_sub.amount, trim(p_reason), auth.uid(), p_request_id)
  returning id into v_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'reverse_remittance', 'remittance', p_id::text, jsonb_strip_nulls(jsonb_build_object(
    'amount', v_sub.amount, 'ps_no', v_sub.ps_no, 'reason', trim(p_reason), 'approved_at', v_approved_at)));
  return v_id;
end $$;
revoke all on function reverse_remittance(uuid, text, text, uuid) from public, anon;
grant execute on function reverse_remittance(uuid, text, text, uuid) to authenticated;

-- 5. Period totals and the monthly chart (014) summed remittance_approvals directly; a reversed approval no longer counts.
create or replace function institution_period_totals(p_from date, p_to date)
returns table (institution_id uuid, collections numeric, payments_count int, other_income numeric, expenses numeric,
               approved_remittance numeric, new_students int)
language plpgsql stable security invoker set search_path = public as $$
#variable_conflict use_column
declare
  v_start timestamptz;
  v_end timestamptz;
begin
  if p_from is null or p_to is null or p_from > p_to then raise exception 'invalid_range'; end if;
  v_start := p_from::timestamp at time zone 'Asia/Dhaka';
  v_end := (p_to + 1)::timestamp at time zone 'Asia/Dhaka';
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
      join remittance_submissions s on s.id = a.submission_id and s.status = 'approved'
      where a.institution_id = i.id and a.approved_at >= v_start and a.approved_at < v_end)::numeric(14,2),
    (select count(*) from students s
      where s.institution_id = i.id and s.admitted_on between p_from and p_to)::int
  from institutions i;
end $$;

create or replace view v_monthly_remittance with (security_invoker = true) as
select a.institution_id, date_trunc('month', a.approved_at at time zone 'Asia/Dhaka')::date as month,
       sum(a.amount)::numeric(14,2) as approved
from remittance_approvals a
join remittance_submissions s on s.id = a.submission_id and s.status = 'approved'
group by a.institution_id, date_trunc('month', a.approved_at at time zone 'Asia/Dhaka')::date;

-- 6. Submissions header + tabs (015): adds the reversed count and total. Return type changes, so drop + create.
drop function if exists remittance_overview(uuid);
create function remittance_overview(p_institution uuid default null)
returns table (
  pending_count int, pending_total numeric,
  approved_month_count int, approved_month_total numeric,
  rejected_month_count int, rejected_month_total numeric,
  received_total numeric, approved_count int, rejected_count int, all_count int,
  reversed_count int, reversed_total numeric
)
language sql stable security invoker set search_path = public as $$
  with b as (select (date_trunc('month', now() at time zone 'Asia/Dhaka')) at time zone 'Asia/Dhaka' as month_start),
  s as (select * from remittance_submissions where p_institution is null or institution_id = p_institution)
  select
    count(*) filter (where status = 'pending')::int,
    coalesce(sum(amount) filter (where status = 'pending'), 0)::numeric(14,2),
    count(*) filter (where status = 'approved' and reviewed_at >= b.month_start)::int,
    coalesce(sum(amount) filter (where status = 'approved' and reviewed_at >= b.month_start), 0)::numeric(14,2),
    count(*) filter (where status = 'rejected' and reviewed_at >= b.month_start)::int,
    coalesce(sum(amount) filter (where status = 'rejected' and reviewed_at >= b.month_start), 0)::numeric(14,2),
    coalesce(sum(amount) filter (where status = 'approved'), 0)::numeric(14,2),
    count(*) filter (where status = 'approved')::int,
    count(*) filter (where status = 'rejected')::int,
    count(*)::int,
    count(*) filter (where status = 'reversed')::int,
    coalesce(sum(amount) filter (where status = 'reversed'), 0)::numeric(14,2)
  from s cross join b;
$$;

-- 7. Review panel facts (016): reference reuse ignores reversed submissions; adds approval time and the reversal.
drop function if exists remittance_review_info(uuid);
create function remittance_review_info(p_id uuid)
returns table (available numeric, received_total numeric, reference_uses int, submitter_name text, free_at_approval numeric,
               approved_at timestamptz, reversed_at timestamptz, reversed_by_name text, reversal_reason text)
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
    rv.reason
  from remittance_submissions s
  left join v_institution_financials f on f.institution_id = s.institution_id
  left join profiles p on p.id = s.submitted_by
  left join remittance_approvals a on a.submission_id = s.id
  left join remittance_reversals rv on rv.submission_id = s.id
  left join profiles rp on rp.id = rv.reversed_by
  where s.id = p_id;
$$;

revoke all on function remittance_overview(uuid), remittance_review_info(uuid) from public, anon;
grant execute on function remittance_overview(uuid), remittance_review_info(uuid) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function remittance_overview(uuid), remittance_review_info(uuid) to service_role;
    grant select on v_monthly_remittance to service_role;
  end if;
end $$;
