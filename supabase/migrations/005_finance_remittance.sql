-- Phase 6: other income, expenses, remittance workflow, derived balances.
create type entry_status as enum ('confirmed', 'voided');
create type remittance_status as enum ('pending', 'approved', 'rejected');

create table other_incomes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id),
  source text not null check (length(trim(source)) > 0),
  amount numeric(12,2) not null check (amount > 0),
  income_date date not null,
  description text,
  status entry_status not null default 'confirmed',
  client_request_id uuid not null,
  created_by uuid not null references profiles(id),
  voided_at timestamptz, voided_by uuid references profiles(id), void_reason text,
  created_at timestamptz not null default now(),
  unique (institution_id, client_request_id),
  check ((status = 'voided') = (voided_at is not null and void_reason is not null))
);

create table expenses (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id),
  category text not null check (length(trim(category)) > 0),
  amount numeric(12,2) not null check (amount > 0),
  expense_date date not null,
  description text,
  status entry_status not null default 'confirmed',
  client_request_id uuid not null,
  created_by uuid not null references profiles(id),
  voided_at timestamptz, voided_by uuid references profiles(id), void_reason text,
  created_at timestamptz not null default now(),
  unique (institution_id, client_request_id),
  check ((status = 'voided') = (voided_at is not null and void_reason is not null))
);

create table remittance_submissions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id),
  amount numeric(12,2) not null check (amount > 0),
  note text,
  status remittance_status not null default 'pending',
  client_request_id uuid not null,
  submitted_by uuid not null references profiles(id),
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  review_note text,
  unique (institution_id, client_request_id),
  unique (id, institution_id),
  check ((status = 'pending') = (reviewed_at is null)),
  check (status <> 'rejected' or length(trim(coalesce(review_note, ''))) >= 3)
);
create index on remittance_submissions (institution_id, status);

create table remittance_approvals (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique,           -- one approval per submission, enforced
  institution_id uuid not null,
  amount numeric(12,2) not null check (amount > 0),
  approved_by uuid not null references profiles(id),
  approved_at timestamptz not null default now(),
  foreign key (submission_id, institution_id) references remittance_submissions (id, institution_id)
);

-- Guards: no deletes; entries only confirmed -> voided; submissions only pending -> approved/rejected.
create or replace function entry_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'ledger rows cannot be deleted'; end if;
  if tg_table_name in ('other_incomes', 'expenses') then
    if old.status = 'voided' then raise exception 'voided entry is final'; end if;
    if new.amount <> old.amount or new.institution_id <> old.institution_id or new.client_request_id <> old.client_request_id
       or new.created_by <> old.created_by then raise exception 'entry fields are immutable'; end if;
  elsif tg_table_name = 'remittance_submissions' then
    if old.status <> 'pending' then raise exception 'reviewed submission is final'; end if;
    if new.amount <> old.amount or new.institution_id <> old.institution_id or new.client_request_id <> old.client_request_id
       or new.submitted_by <> old.submitted_by then raise exception 'submission fields are immutable'; end if;
  else
    raise exception '% rows are immutable', tg_table_name;
  end if;
  return new;
end $$;
create trigger inc_guard before update or delete on other_incomes for each row execute function entry_guard();
create trigger exp_guard before update or delete on expenses for each row execute function entry_guard();
create trigger rem_guard before update or delete on remittance_submissions for each row execute function entry_guard();
create trigger apr_guard before update or delete on remittance_approvals for each row execute function entry_guard();

-- Single source of truth for money. Remittance is an internal transfer: it never counts as income.
create or replace function _financials(p_inst uuid)
returns table (collections numeric, other_income numeric, expenses numeric, approved_remittance numeric,
               pending_remittance numeric, available numeric, available_to_remit numeric)
language sql stable security definer set search_path = public as $$
  with c as (
    select
      (select coalesce(sum(amount), 0) from payments where institution_id = p_inst and status = 'confirmed') as col,
      (select coalesce(sum(amount), 0) from other_incomes where institution_id = p_inst and status = 'confirmed') as inc,
      (select coalesce(sum(amount), 0) from expenses where institution_id = p_inst and status = 'confirmed') as exp,
      (select coalesce(sum(amount), 0) from remittance_submissions where institution_id = p_inst and status = 'approved') as apr,
      (select coalesce(sum(amount), 0) from remittance_submissions where institution_id = p_inst and status = 'pending') as pen
  )
  select col, inc, exp, apr, pen, col + inc - exp - apr, col + inc - exp - apr - pen from c;
$$;
revoke all on function _financials(uuid) from public, anon, authenticated;

create view v_institution_financials with (security_invoker = true) as
select i.id as institution_id, f.*
from institutions i
cross join lateral (
  select
    (select coalesce(sum(amount), 0) from payments where institution_id = i.id and status = 'confirmed') as collections,
    (select coalesce(sum(amount), 0) from other_incomes where institution_id = i.id and status = 'confirmed') as other_income,
    (select coalesce(sum(amount), 0) from expenses where institution_id = i.id and status = 'confirmed') as expenses,
    (select coalesce(sum(amount), 0) from remittance_submissions where institution_id = i.id and status = 'approved') as approved_remittance,
    (select coalesce(sum(amount), 0) from remittance_submissions where institution_id = i.id and status = 'pending') as pending_remittance
) f0
cross join lateral (
  select f0.collections + f0.other_income - f0.expenses - f0.approved_remittance as available,
         f0.collections + f0.other_income - f0.expenses - f0.approved_remittance - f0.pending_remittance as available_to_remit
) f1
cross join lateral (select f0.collections, f0.other_income, f0.expenses, f0.approved_remittance, f0.pending_remittance, f1.available, f1.available_to_remit) f;

-- Lock helper: serialises everything that can reduce spendable money for one institution.
create or replace function _lock_institution(p_inst uuid) returns void language sql security definer set search_path = public as $$
  select 1 from institutions where id = p_inst for update;
$$;
revoke all on function _lock_institution(uuid) from public, anon, authenticated;

create or replace function record_income(p_source text, p_amount numeric, p_date date, p_desc text, p_request_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_inst uuid := my_institution_id(); v_id uuid;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then raise exception 'invalid_amount'; end if;
  if p_date > (now() at time zone 'Asia/Dhaka')::date then raise exception 'future_date'; end if;
  select id into v_id from other_incomes where institution_id = v_inst and client_request_id = p_request_id;
  if found then return v_id; end if;
  insert into other_incomes (institution_id, source, amount, income_date, description, client_request_id, created_by)
  values (v_inst, trim(p_source), p_amount, p_date, nullif(trim(p_desc), ''), p_request_id, auth.uid()) returning id into v_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'record_income', 'other_income', v_id::text, jsonb_build_object('amount', p_amount, 'source', trim(p_source)));
  return v_id;
end $$;

create or replace function record_expense(p_category text, p_amount numeric, p_date date, p_desc text, p_request_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_inst uuid := my_institution_id(); v_id uuid; v_free numeric;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then raise exception 'invalid_amount'; end if;
  if p_date > (now() at time zone 'Asia/Dhaka')::date then raise exception 'future_date'; end if;
  perform _lock_institution(v_inst);
  select id into v_id from expenses where institution_id = v_inst and client_request_id = p_request_id;
  if found then return v_id; end if;
  select available_to_remit into v_free from _financials(v_inst);
  if p_amount > v_free then raise exception 'insufficient_balance'; end if;
  insert into expenses (institution_id, category, amount, expense_date, description, client_request_id, created_by)
  values (v_inst, trim(p_category), p_amount, p_date, nullif(trim(p_desc), ''), p_request_id, auth.uid()) returning id into v_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'record_expense', 'expense', v_id::text, jsonb_build_object('amount', p_amount, 'category', trim(p_category)));
  return v_id;
end $$;

create or replace function void_income(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_inst uuid := my_institution_id(); v_amt numeric; v_status entry_status; v_free numeric;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_reason is null or length(trim(p_reason)) < 5 then raise exception 'reason_required'; end if;
  perform _lock_institution(v_inst);
  select amount, status into v_amt, v_status from other_incomes where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'entry_not_found'; end if;
  if v_status = 'voided' then raise exception 'already_voided'; end if;
  select available_to_remit into v_free from _financials(v_inst);
  if v_free - v_amt < 0 then raise exception 'funds_committed'; end if;
  update other_incomes set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason) where id = p_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'void_income', 'other_income', p_id::text, jsonb_build_object('reason', trim(p_reason)));
end $$;

create or replace function void_expense(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_inst uuid := my_institution_id(); v_status entry_status;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_reason is null or length(trim(p_reason)) < 5 then raise exception 'reason_required'; end if;
  perform _lock_institution(v_inst);
  select status into v_status from expenses where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'entry_not_found'; end if;
  if v_status = 'voided' then raise exception 'already_voided'; end if;
  update expenses set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason) where id = p_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'void_expense', 'expense', p_id::text, jsonb_build_object('reason', trim(p_reason)));
end $$;

-- Replaces the Phase 4 version: voiding a collection must not leave committed money uncovered.
create or replace function void_payment(p_payment uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_inst uuid := my_institution_id(); v_status payment_status; v_amt numeric; v_free numeric;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_reason is null or length(trim(p_reason)) < 5 then raise exception 'reason_required'; end if;
  perform _lock_institution(v_inst);
  select status, amount into v_status, v_amt from payments where id = p_payment and institution_id = v_inst for update;
  if not found then raise exception 'payment_not_found'; end if;
  if v_status = 'voided' then raise exception 'already_voided'; end if;
  select available_to_remit into v_free from _financials(v_inst);
  if v_free - v_amt < 0 then raise exception 'funds_committed'; end if;
  update payments set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason) where id = p_payment;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'void_payment', 'payment', p_payment::text, jsonb_build_object('reason', trim(p_reason)));
end $$;

create or replace function submit_remittance(p_amount numeric, p_note text, p_request_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_inst uuid := my_institution_id(); v_id uuid; v_free numeric;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then raise exception 'invalid_amount'; end if;
  perform _lock_institution(v_inst);
  select id into v_id from remittance_submissions where institution_id = v_inst and client_request_id = p_request_id;
  if found then return v_id; end if;
  select available_to_remit into v_free from _financials(v_inst);
  if p_amount > v_free then raise exception 'insufficient_balance'; end if;
  insert into remittance_submissions (institution_id, amount, note, client_request_id, submitted_by)
  values (v_inst, p_amount, nullif(trim(p_note), ''), p_request_id, auth.uid()) returning id into v_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'submit_remittance', 'remittance', v_id::text, jsonb_build_object('amount', p_amount));
  return v_id;
end $$;

create or replace function review_remittance(p_id uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_sub remittance_submissions%rowtype;
begin
  if not is_super_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_sub from remittance_submissions where id = p_id for update;
  if not found then raise exception 'submission_not_found'; end if;
  if v_sub.status <> 'pending' then raise exception 'not_pending'; end if;
  if not p_approve and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'note_required'; end if;
  update remittance_submissions
     set status = case when p_approve then 'approved'::remittance_status else 'rejected'::remittance_status end,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(coalesce(p_note, '')), '')
   where id = p_id;
  if p_approve then
    insert into remittance_approvals (submission_id, institution_id, amount, approved_by)
    values (v_sub.id, v_sub.institution_id, v_sub.amount, auth.uid());
  end if;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_sub.institution_id, case when p_approve then 'approve_remittance' else 'reject_remittance' end,
          'remittance', p_id::text, jsonb_build_object('amount', v_sub.amount, 'note', nullif(trim(coalesce(p_note, '')), '')));
end $$;

-- RLS / grants: reads only, writes only through the functions.
alter table other_incomes enable row level security;
alter table expenses enable row level security;
alter table remittance_submissions enable row level security;
alter table remittance_approvals enable row level security;
revoke all on other_incomes, expenses, remittance_submissions, remittance_approvals, v_institution_financials from anon, authenticated;
grant select on other_incomes, expenses, remittance_submissions, remittance_approvals, v_institution_financials to authenticated;
create policy inc_sel on other_incomes for select to authenticated using (is_super_admin() or institution_id = my_institution_id());
create policy exp_sel on expenses for select to authenticated using (is_super_admin() or institution_id = my_institution_id());
create policy rem_sel on remittance_submissions for select to authenticated using (is_super_admin() or institution_id = my_institution_id());
create policy apr_sel on remittance_approvals for select to authenticated using (is_super_admin() or institution_id = my_institution_id());

revoke all on function record_income(text, numeric, date, text, uuid), record_expense(text, numeric, date, text, uuid),
  void_income(uuid, text), void_expense(uuid, text), submit_remittance(numeric, text, uuid), review_remittance(uuid, boolean, text),
  void_payment(uuid, text) from public, anon;
grant execute on function record_income(text, numeric, date, text, uuid), record_expense(text, numeric, date, text, uuid),
  void_income(uuid, text), void_expense(uuid, text), submit_remittance(numeric, text, uuid), review_remittance(uuid, boolean, text),
  void_payment(uuid, text) to authenticated;
