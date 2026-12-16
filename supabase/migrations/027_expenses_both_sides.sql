-- 027: income & expenses from both sides (PR 5.4).
--
-- What changes:
--  1. expenses.paid_by: 'institution' (the Institution Admin spent collected money) or 'headquarters' (the Super Admin
--     paid from head office). Text + CHECK, not an enum, so nothing here has to run alone.
--  2. finance_categories: per-institution expense / other-income categories. Every institution gets the fixed starting
--     list (code set, label from the app's messages); either admin may add more (name as typed). Never deleted, only
--     deactivated; a recorded entry keeps its category. expenses / other_incomes get category_id (backfilled).
--  3. Money: only institution-paid expenses reduce Available (and so the remittance cap). Head-office expenses do not.
--     Owner's net per institution = approved remittance (reversed excluded) − head-office expenses (voided excluded).
--     _financials (same signature), v_institution_financials (+ hq_expenses, owner_net), v_monthly_summary
--     (+ hq_expenses), institution_period_totals and report_monthly (+ hq_expenses; report net subtracts both).
--  4. Writes (SECURITY DEFINER, audited, paid_by in every audit row):
--     record_expense  IA: paid_by 'institution' only, own institution, capped at Available − Pending.
--                     SA: paid_by 'headquarters' only, p_inst required, no cap (it does not touch Available).
--     void_expense    IA: only entries they recorded. SA: any expense. Reason ≥ 10 characters.
--     record_income   IA only (unchanged rule), now with a category.
--     void_income     IA only, only entries they recorded, reason ≥ 10, funds_committed check kept.
--     add_finance_category / set_finance_category_active: IA for their institution, SA for any.
--  5. Reads: finance_entries (one page of expenses + other income, with recorder and voider names: the Institution
--     Admin cannot read other profiles, so this is SECURITY DEFINER with an explicit access check), finance_summary
--     (the cards and the month summary, identical on both sides), owner_net_overview (Super Admin overview).
--     institution_view (026) gains hq_expenses and owner_net.
--
-- Signatures of record_expense / record_income change (category id instead of free text): the old ones are dropped,
-- so the app must be deployed right after this file runs (the old Add expense form fails until then).
-- Run after 026. Nothing here needs to run alone. No applied migration is edited.

-- ───────────────────────── 1. categories ─────────────────────────
create table finance_categories (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id),
  kind text not null check (kind in ('expense', 'income')),
  code text check (code is null or code ~ '^[a-z_]+$'),          -- built-in (label from the app); null = custom
  name text check (name is null or length(name) between 2 and 60), -- custom name as typed
  active boolean not null default true,
  sort_order int not null default 100,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  check ((code is null) <> (name is null)),
  unique (id, institution_id)
);
create unique index finance_categories_code_key on finance_categories (institution_id, kind, code) where code is not null;
create unique index finance_categories_name_key on finance_categories (institution_id, kind, lower(name)) where name is not null;
create index finance_categories_inst_idx on finance_categories (institution_id, kind, active, sort_order);

-- Only `active` may change; rows are never deleted or truncated.
create or replace function finance_category_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'categories cannot be deleted'; end if;
  if (new.id, new.institution_id, new.kind, new.code, new.name, new.created_by, new.created_at)
     is distinct from (old.id, old.institution_id, old.kind, old.code, old.name, old.created_by, old.created_at) then
    raise exception 'category fields are immutable';
  end if;
  return new;
end $$;
create trigger finance_categories_guard before update or delete on finance_categories for each row execute function finance_category_guard();
create trigger finance_categories_no_truncate before truncate on finance_categories for each statement execute function block_truncate();
revoke all on function finance_category_guard() from public;

alter table finance_categories enable row level security;
revoke all on finance_categories from anon, authenticated;
grant select on finance_categories to authenticated;
create policy fcat_sel on finance_categories for select to authenticated
  using ((select is_super_admin()) or institution_id = (select my_institution_id()));

-- The fixed starting list, for one institution (idempotent). Called for every institution now and for new ones.
create or replace function _seed_finance_categories(p_inst uuid) returns void
language sql security definer set search_path = public as $$
  insert into finance_categories (institution_id, kind, code, sort_order)
  select p_inst, k, c, o
  from (values
    ('expense', 'salary', 1), ('expense', 'rent', 2), ('expense', 'utilities', 3), ('expense', 'supplies', 4),
    ('expense', 'maintenance', 5), ('expense', 'transport', 6), ('expense', 'events', 7), ('expense', 'other', 99),
    ('income', 'donation', 1), ('income', 'rent_income', 2), ('income', 'other', 99)
  ) v(k, c, o)
  on conflict (institution_id, kind, code) where code is not null do nothing;
$$;
revoke all on function _seed_finance_categories(uuid) from public, anon, authenticated;

create or replace function institutions_seed_categories() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform _seed_finance_categories(new.id);
  return new;
end $$;
revoke all on function institutions_seed_categories() from public;
create trigger institutions_seed_categories after insert on institutions for each row execute function institutions_seed_categories();

select _seed_finance_categories(id) from institutions;

-- ───────────────────────── 2. columns + backfill ─────────────────────────
alter table expenses add column paid_by text not null default 'institution' check (paid_by in ('institution', 'headquarters'));
alter table expenses add column category_id uuid;
alter table other_incomes add column category_id uuid;

-- Existing free-text values: a built-in whose code matches (case and spaces ignored) or a custom category of that name.
insert into finance_categories (institution_id, kind, name, created_by)
select distinct on (e.institution_id, lower(trim(e.category))) e.institution_id, 'expense', left(trim(e.category), 60), e.created_by
from expenses e
where length(trim(e.category)) >= 2
  and not exists (select 1 from finance_categories c where c.institution_id = e.institution_id and c.kind = 'expense'
                  and (c.code = lower(replace(trim(e.category), ' ', '_')) or lower(c.name) = lower(trim(e.category))))
on conflict do nothing;
insert into finance_categories (institution_id, kind, name, created_by)
select distinct on (o.institution_id, lower(trim(o.source))) o.institution_id, 'income', left(trim(o.source), 60), o.created_by
from other_incomes o
where length(trim(o.source)) >= 2
  and not exists (select 1 from finance_categories c where c.institution_id = o.institution_id and c.kind = 'income'
                  and (c.code = lower(replace(trim(o.source), ' ', '_')) or lower(c.name) = lower(trim(o.source))))
on conflict do nothing;

-- The guards forbid changing other columns, not filling these new ones (entry_guard compares fixed columns only).
update expenses e set category_id = coalesce(
  (select c.id from finance_categories c where c.institution_id = e.institution_id and c.kind = 'expense'
     and (c.code = lower(replace(trim(e.category), ' ', '_')) or lower(c.name) = lower(trim(e.category))) limit 1),
  (select c.id from finance_categories c where c.institution_id = e.institution_id and c.kind = 'expense' and c.code = 'other'));
update other_incomes o set category_id = coalesce(
  (select c.id from finance_categories c where c.institution_id = o.institution_id and c.kind = 'income'
     and (c.code = lower(replace(trim(o.source), ' ', '_')) or lower(c.name) = lower(trim(o.source))) limit 1),
  (select c.id from finance_categories c where c.institution_id = o.institution_id and c.kind = 'income' and c.code = 'other'));

alter table expenses alter column category_id set not null;
alter table other_incomes alter column category_id set not null;
alter table expenses add constraint expenses_category_fk foreign key (category_id, institution_id) references finance_categories (id, institution_id);
alter table other_incomes add constraint other_incomes_category_fk foreign key (category_id, institution_id) references finance_categories (id, institution_id);
create index expenses_category_idx on expenses (category_id);
create index other_incomes_category_idx on other_incomes (category_id);
create index expenses_inst_paid_by_idx on expenses (institution_id, paid_by) where status = 'confirmed';

-- paid_by and category_id are fixed once recorded (method was already, 011).
create or replace function entry_detail_guard() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'payments' then
    if new.reference is distinct from old.reference then raise exception 'payment fields are immutable'; end if;
  elsif tg_table_name = 'expenses' then
    if (new.method, new.paid_by, new.category_id) is distinct from (old.method, old.paid_by, old.category_id) then
      raise exception 'entry fields are immutable';
    end if;
  elsif tg_table_name = 'other_incomes' then
    if new.category_id is distinct from old.category_id then raise exception 'entry fields are immutable'; end if;
  elsif tg_table_name = 'remittance_submissions' then
    if (new.ps_no, new.period, new.method, new.paid_on, new.reference) is distinct from
       (old.ps_no, old.period, old.method, old.paid_on, old.reference) then
      raise exception 'submission fields are immutable';
    end if;
  end if;
  return new;
end $$;
create trigger other_incomes_detail_guard before update on other_incomes for each row execute function entry_detail_guard();

-- ───────────────────────── 3. money ─────────────────────────
-- Same signature and columns as 005: `expenses` is now the institution-paid part only, which is what Available uses.
create or replace function _financials(p_inst uuid)
returns table (collections numeric, other_income numeric, expenses numeric, approved_remittance numeric,
               pending_remittance numeric, available numeric, available_to_remit numeric)
language sql stable security definer set search_path = public as $$
  -- materialized: each sum runs once (inlined, the payments sum ran once per output column that uses it; found by the
  -- 5.4 load test, ≈ 3× slower on 60,000 payments; the shape dates from 005).
  with c as materialized (
    select
      (select coalesce(sum(amount), 0) from payments where institution_id = p_inst and status = 'confirmed') as col,
      (select coalesce(sum(amount), 0) from other_incomes where institution_id = p_inst and status = 'confirmed') as inc,
      (select coalesce(sum(amount), 0) from expenses where institution_id = p_inst and status = 'confirmed' and paid_by = 'institution') as exp,
      (select coalesce(sum(amount), 0) from remittance_submissions where institution_id = p_inst and status = 'approved') as apr,
      (select coalesce(sum(amount), 0) from remittance_submissions where institution_id = p_inst and status = 'pending') as pen
  )
  select col, inc, exp, apr, pen, col + inc - exp - apr, col + inc - exp - apr - pen from c;
$$;
revoke all on function _financials(uuid) from public, anon, authenticated;

-- Same columns in the same order, then hq_expenses and owner_net appended.
create or replace view v_institution_financials with (security_invoker = true) as
select i.id as institution_id, f0.collections, f0.other_income, f0.expenses, f0.approved_remittance, f0.pending_remittance,
       f0.collections + f0.other_income - f0.expenses - f0.approved_remittance as available,
       f0.collections + f0.other_income - f0.expenses - f0.approved_remittance - f0.pending_remittance as available_to_remit,
       f0.hq_expenses,
       f0.approved_remittance - f0.hq_expenses as owner_net
from institutions i
cross join lateral (
  select
    (select coalesce(sum(amount), 0) from payments where institution_id = i.id and status = 'confirmed') as collections,
    (select coalesce(sum(amount), 0) from other_incomes where institution_id = i.id and status = 'confirmed') as other_income,
    (select coalesce(sum(amount), 0) from expenses where institution_id = i.id and status = 'confirmed' and paid_by = 'institution') as expenses,
    (select coalesce(sum(amount), 0) from remittance_submissions where institution_id = i.id and status = 'approved') as approved_remittance,
    (select coalesce(sum(amount), 0) from remittance_submissions where institution_id = i.id and status = 'pending') as pending_remittance,
    (select coalesce(sum(amount), 0) from expenses where institution_id = i.id and status = 'confirmed' and paid_by = 'headquarters') as hq_expenses
  offset 0  -- fence: each sum runs once (pulled up, collections was summed again for available and available_to_remit)
) f0;

create or replace view v_monthly_summary with (security_invoker = true) as
select institution_id, date_trunc('month', d)::date as month,
       sum(col)::numeric(14,2) as collections, sum(inc)::numeric(14,2) as other_income, sum(exp)::numeric(14,2) as expenses,
       sum(hq)::numeric(14,2) as hq_expenses
from (
  select institution_id, (paid_at at time zone 'Asia/Dhaka')::date as d, amount as col, 0::numeric as inc, 0::numeric as exp, 0::numeric as hq
    from payments where status = 'confirmed'
  union all
  select institution_id, income_date, 0, amount, 0, 0 from other_incomes where status = 'confirmed'
  union all
  select institution_id, expense_date, 0, 0, case when paid_by = 'institution' then amount else 0 end,
         case when paid_by = 'headquarters' then amount else 0 end
    from expenses where status = 'confirmed'
) t
group by institution_id, date_trunc('month', d)::date;

-- 018b + hq_expenses (appended). `expenses` = institution-paid.
drop function if exists institution_period_totals(date, date);
-- p_inst (new, optional): one institution only. institution_view needs one; without it every institution's sums ran
-- and were filtered afterwards (found by the 5.4 load test). Callers that pass two arguments are unchanged.
create function institution_period_totals(p_from date, p_to date, p_inst uuid default null)
returns table (institution_id uuid, collections numeric, payments_count int, other_income numeric, expenses numeric,
               approved_remittance numeric, new_students int, hq_expenses numeric)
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
      where e.institution_id = i.id and e.status = 'confirmed' and e.paid_by = 'institution'
        and e.expense_date between p_from and p_to)::numeric(14,2),
    (select coalesce(sum(a.amount), 0) from remittance_approvals a
      join remittance_submissions s on s.id = a.submission_id and s.status = 'approved'
      where a.institution_id = i.id and a.approved_at >= v_start and a.approved_at < v_end)::numeric(14,2),
    (select count(*) from students s
      where s.institution_id = i.id and s.admitted_on between p_from and p_to)::int,
    (select coalesce(sum(e.amount), 0) from expenses e
      where e.institution_id = i.id and e.status = 'confirmed' and e.paid_by = 'headquarters'
        and e.expense_date between p_from and p_to)::numeric(14,2)
  from institutions i
  where p_inst is null or i.id = p_inst;
end $$;
revoke all on function institution_period_totals(date, date, uuid) from public, anon;
grant execute on function institution_period_totals(date, date, uuid) to authenticated;

-- 017 + hq_expenses. `expenses` = institution-paid; net = collections + other income − both kinds of expense.
drop function if exists report_monthly(date, date, uuid);
create function report_monthly(p_from date, p_to date, p_inst uuid default null)
returns table (month date, collections numeric, other_income numeric, expenses numeric, hq_expenses numeric, net numeric)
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
  e as (select date_trunc('month', x.expense_date)::date as mo,
               sum(x.amount) filter (where x.paid_by = 'institution') as s,
               sum(x.amount) filter (where x.paid_by = 'headquarters') as h
          from expenses x
         where x.status = 'confirmed' and x.expense_date between v_from and v_last
           and (p_inst is null or x.institution_id = p_inst)
         group by 1),
  r as (select m.mo, coalesce(c.s, 0) as col, coalesce(i.s, 0) as inc, coalesce(e.s, 0) as exp, coalesce(e.h, 0) as hq
          from m left join c on c.mo = m.mo left join i on i.mo = m.mo left join e on e.mo = m.mo)
  select r.mo, sum(r.col)::numeric(14,2), sum(r.inc)::numeric(14,2), sum(r.exp)::numeric(14,2), sum(r.hq)::numeric(14,2),
         (sum(r.col) + sum(r.inc) - sum(r.exp) - sum(r.hq))::numeric(14,2)
    from r
   group by rollup (r.mo)
   order by r.mo nulls last;
end $$;
revoke all on function report_monthly(date, date, uuid) from public, anon;
grant execute on function report_monthly(date, date, uuid) to authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function institution_period_totals(date, date, uuid), report_monthly(date, date, uuid) to service_role;
    grant select on finance_categories to service_role;
  end if;
end $$;

-- ───────────────────────── 4. writes ─────────────────────────
-- The category must belong to the institution, be of the right kind and be active.
create or replace function _entry_category(p_inst uuid, p_kind text, p_id uuid) returns finance_categories
language plpgsql stable security definer set search_path = public as $$
declare c finance_categories;
begin
  select * into c from finance_categories where id = p_id and institution_id = p_inst and kind = p_kind;
  if not found then raise exception 'category_not_found'; end if;
  if not c.active then raise exception 'category_inactive'; end if;
  return c;
end $$;
revoke all on function _entry_category(uuid, text, uuid) from public, anon, authenticated;

drop function if exists record_expense(text, numeric, date, text, uuid, payment_method);
create function record_expense(p_category_id uuid, p_amount numeric, p_date date, p_desc text, p_request_id uuid,
  p_method payment_method default null, p_paid_by text default 'institution', p_inst uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_inst uuid; v_id uuid; v_free numeric; v_cat finance_categories; v_paid text := coalesce(p_paid_by, 'institution');
begin
  if v_paid not in ('institution', 'headquarters') then raise exception 'invalid_paid_by'; end if;
  if coalesce(is_super_admin(), false) then
    -- The Super Admin's only expense: paid from head office, for a named institution.
    if v_paid <> 'headquarters' then raise exception 'forbidden' using errcode = '42501'; end if;
    select id into v_inst from institutions where id = p_inst;
    if v_inst is null then raise exception 'institution_not_found'; end if;
  else
    v_inst := my_institution_id();
    if v_inst is null or v_paid <> 'institution' or (p_inst is not null and p_inst <> v_inst) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then raise exception 'invalid_amount'; end if;
  if p_date is null or p_date > (now() at time zone 'Asia/Dhaka')::date then raise exception 'future_date'; end if;
  perform _lock_institution(v_inst);
  select id into v_id from expenses where institution_id = v_inst and client_request_id = p_request_id;
  if found then return v_id; end if;
  v_cat := _entry_category(v_inst, 'expense', p_category_id);
  if v_paid = 'institution' then
    select available_to_remit into v_free from _financials(v_inst);
    if p_amount > v_free then raise exception 'insufficient_balance'; end if;
  end if;
  insert into expenses (institution_id, category, category_id, paid_by, amount, expense_date, description, method, client_request_id, created_by)
  values (v_inst, coalesce(v_cat.code, v_cat.name), v_cat.id, v_paid, p_amount, p_date, nullif(trim(p_desc), ''), p_method, p_request_id, auth.uid())
  returning id into v_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'record_expense', 'expense', v_id::text, jsonb_strip_nulls(jsonb_build_object(
    'amount', p_amount, 'category', coalesce(v_cat.code, v_cat.name), 'method', p_method, 'paid_by', v_paid, 'date', p_date)));
  return v_id;
end $$;

create or replace function void_expense(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_inst uuid; v_sa boolean := coalesce(is_super_admin(), false); e expenses;
begin
  if not v_sa and my_institution_id() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_reason is null or length(trim(p_reason)) < 10 then raise exception 'reason_required'; end if;
  select institution_id into v_inst from expenses where id = p_id;  -- institution_id is immutable (entry_guard)
  if v_inst is null or (not v_sa and v_inst <> my_institution_id()) then raise exception 'entry_not_found'; end if;
  perform _lock_institution(v_inst);
  select * into e from expenses where id = p_id for update;
  if e.status = 'voided' then raise exception 'already_voided'; end if;
  -- An Institution Admin voids only what they recorded (head-office entries included: those are never theirs).
  if not v_sa and e.created_by is distinct from auth.uid() then raise exception 'not_own_entry' using errcode = '42501'; end if;
  update expenses set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason) where id = p_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'void_expense', 'expense', p_id::text, jsonb_build_object(
    'reason', trim(p_reason), 'amount', e.amount, 'paid_by', e.paid_by, 'category', e.category));
end $$;

drop function if exists record_income(text, numeric, date, text, uuid);
create function record_income(p_category_id uuid, p_amount numeric, p_date date, p_desc text, p_request_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_inst uuid := my_institution_id(); v_id uuid; v_cat finance_categories;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then raise exception 'invalid_amount'; end if;
  if p_date is null or p_date > (now() at time zone 'Asia/Dhaka')::date then raise exception 'future_date'; end if;
  select id into v_id from other_incomes where institution_id = v_inst and client_request_id = p_request_id;
  if found then return v_id; end if;
  v_cat := _entry_category(v_inst, 'income', p_category_id);
  begin
    insert into other_incomes (institution_id, source, category_id, amount, income_date, description, client_request_id, created_by)
    values (v_inst, coalesce(v_cat.code, v_cat.name), v_cat.id, p_amount, p_date, nullif(trim(p_desc), ''), p_request_id, auth.uid())
    returning id into v_id;
  exception when unique_violation then
    select id into v_id from other_incomes where institution_id = v_inst and client_request_id = p_request_id;
    return v_id;
  end;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'record_income', 'other_income', v_id::text, jsonb_build_object(
    'amount', p_amount, 'source', coalesce(v_cat.code, v_cat.name), 'date', p_date));
  return v_id;
end $$;

create or replace function void_income(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_inst uuid := my_institution_id(); o other_incomes; v_free numeric;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_reason is null or length(trim(p_reason)) < 10 then raise exception 'reason_required'; end if;
  perform _lock_institution(v_inst);
  select * into o from other_incomes where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'entry_not_found'; end if;
  if o.status = 'voided' then raise exception 'already_voided'; end if;
  if o.created_by is distinct from auth.uid() then raise exception 'not_own_entry' using errcode = '42501'; end if;
  select available_to_remit into v_free from _financials(v_inst);
  if v_free - o.amount < 0 then raise exception 'funds_committed'; end if;
  update other_incomes set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason) where id = p_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'void_income', 'other_income', p_id::text, jsonb_build_object(
    'reason', trim(p_reason), 'amount', o.amount, 'source', o.source));
end $$;

-- Who may manage an institution's categories: its own admin, or the Super Admin.
create or replace function _category_inst(p_inst uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_inst uuid;
begin
  if coalesce(is_super_admin(), false) then
    select id into v_inst from institutions where id = p_inst;
    if v_inst is null then raise exception 'institution_not_found'; end if;
    return v_inst;
  end if;
  v_inst := my_institution_id();
  if v_inst is null or (p_inst is not null and p_inst <> v_inst) then raise exception 'forbidden' using errcode = '42501'; end if;
  return v_inst;
end $$;
revoke all on function _category_inst(uuid) from public, anon, authenticated;

create or replace function add_finance_category(p_kind text, p_name text, p_inst uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _category_inst(p_inst); v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'); v_id uuid;
begin
  if p_kind not in ('expense', 'income') then raise exception 'invalid_kind'; end if;
  if length(v_name) < 2 or length(v_name) > 60 then raise exception 'invalid_name'; end if;
  perform _lock_institution(v_inst);
  if exists (select 1 from finance_categories where institution_id = v_inst and kind = p_kind
             and (lower(name) = lower(v_name) or code = lower(replace(v_name, ' ', '_')))) then
    raise exception 'duplicate_category';
  end if;
  insert into finance_categories (institution_id, kind, name, created_by) values (v_inst, p_kind, v_name, auth.uid())
  returning id into v_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'add_finance_category', 'finance_category', v_id::text, jsonb_build_object('kind', p_kind, 'name', v_name));
  return v_id;
end $$;

create or replace function set_finance_category_active(p_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare c finance_categories;
begin
  select * into c from finance_categories where id = p_id;
  if not found then raise exception 'category_not_found'; end if;
  perform _category_inst(c.institution_id);  -- forbidden for another institution's admin
  if p_active is null then raise exception 'invalid_state'; end if;
  if c.active = p_active then return; end if;
  update finance_categories set active = p_active where id = p_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), c.institution_id, case when p_active then 'activate_finance_category' else 'deactivate_finance_category' end,
          'finance_category', p_id::text, jsonb_strip_nulls(jsonb_build_object('kind', c.kind, 'code', c.code, 'name', c.name)));
end $$;

revoke all on function record_expense(uuid, numeric, date, text, uuid, payment_method, text, uuid), void_expense(uuid, text),
  record_income(uuid, numeric, date, text, uuid), void_income(uuid, text),
  add_finance_category(text, text, uuid), set_finance_category_active(uuid, boolean) from public, anon;
grant execute on function record_expense(uuid, numeric, date, text, uuid, payment_method, text, uuid), void_expense(uuid, text),
  record_income(uuid, numeric, date, text, uuid), void_income(uuid, text),
  add_finance_category(text, text, uuid), set_finance_category_active(uuid, boolean) to authenticated;

-- ───────────────────────── 5. reads ─────────────────────────
create or replace function _can_read_institution(p_inst uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_inst is not null and coalesce(is_super_admin() or p_inst = my_institution_id(), false);
$$;
revoke all on function _can_read_institution(uuid) from public, anon, authenticated;

-- One page of an institution's expenses and other income, newest first, with who recorded / voided each row.
-- p_type: all | expense | income. p_month: first day of a month (null = all time). p_paid_by: institution | headquarters.
-- total_count is the number of matching rows (for the pager). At most 100 rows per page.
create or replace function finance_entries(p_inst uuid, p_type text default 'all', p_month date default null,
  p_category uuid default null, p_paid_by text default null, p_limit int default 25, p_offset int default 0)
returns table (kind text, id uuid, entry_date date, category_id uuid, category_code text, category_name text, note text,
  paid_by text, method payment_method, amount numeric, status entry_status, created_by uuid, recorder_name text,
  created_at timestamptz, voided_at timestamptz, voided_by_name text, void_reason text, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_from date := date_trunc('month', p_month)::date;
  v_to date := (date_trunc('month', p_month) + interval '1 month')::date - 1;
begin
  if not _can_read_institution(p_inst) then raise exception 'forbidden' using errcode = '42501'; end if;
  if coalesce(p_type, 'all') not in ('all', 'expense', 'income') then raise exception 'invalid_type'; end if;
  if p_paid_by is not null and p_paid_by not in ('institution', 'headquarters') then raise exception 'invalid_paid_by'; end if;
  return query
  with x as (
    select 'expense'::text as kind, e.id, e.expense_date as d, e.category_id, e.description, e.paid_by, e.method, e.amount,
           e.status, e.created_by, e.created_at, e.voided_at, e.voided_by, e.void_reason
      from expenses e
     where e.institution_id = p_inst and coalesce(p_type, 'all') in ('all', 'expense')
       and (p_month is null or e.expense_date between v_from and v_to)
       and (p_category is null or e.category_id = p_category)
       and (p_paid_by is null or e.paid_by = p_paid_by)
    union all
    select 'income', o.id, o.income_date, o.category_id, o.description, 'institution', null::payment_method, o.amount,
           o.status, o.created_by, o.created_at, o.voided_at, o.voided_by, o.void_reason
      from other_incomes o
     where o.institution_id = p_inst and coalesce(p_type, 'all') in ('all', 'income')
       and (p_month is null or o.income_date between v_from and v_to)
       and (p_category is null or o.category_id = p_category)
       and (p_paid_by is null or p_paid_by = 'institution')
  ),
  pg as (
    select x.*, count(*) over () as n from x
     order by x.d desc, x.created_at desc, x.id
     limit least(greatest(coalesce(p_limit, 25), 1), 100) offset greatest(coalesce(p_offset, 0), 0)
  )
  select pg.kind, pg.id, pg.d, pg.category_id, c.code, c.name, pg.description, pg.paid_by, pg.method, pg.amount::numeric(14,2),
         pg.status, pg.created_by, rp.full_name, pg.created_at, pg.voided_at, vp.full_name, pg.void_reason, pg.n
    from pg
    join finance_categories c on c.id = pg.category_id
    left join profiles rp on rp.id = pg.created_by
    left join profiles vp on vp.id = pg.voided_by
   order by pg.d desc, pg.created_at desc, pg.id;
end $$;

-- The cards and the month summary. Identical for both sides (same function, same institution, same month).
create or replace function finance_summary(p_inst uuid, p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Dhaka')::date))::date;
  v_end date := (date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Dhaka')::date)) + interval '1 month')::date - 1;
  f record; m record; v_hq numeric; v_inc record;
begin
  if not _can_read_institution(p_inst) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into f from _financials(p_inst);
  select coalesce(sum(amount), 0) into v_hq from expenses where institution_id = p_inst and status = 'confirmed' and paid_by = 'headquarters';
  select coalesce(sum(amount) filter (where paid_by = 'institution'), 0) as inst_sum,
         count(*) filter (where paid_by = 'institution') as inst_n,
         coalesce(sum(amount) filter (where paid_by = 'headquarters'), 0) as hq_sum,
         count(*) filter (where paid_by = 'headquarters') as hq_n
    into m from expenses where institution_id = p_inst and status = 'confirmed' and expense_date between v_month and v_end;
  select coalesce(sum(amount), 0) as s, count(*) as n into v_inc
    from other_incomes where institution_id = p_inst and status = 'confirmed' and income_date between v_month and v_end;
  return jsonb_build_object(
    'month', to_char(v_month, 'YYYY-MM'),
    'collections', f.collections::numeric(14,2), 'other_income', f.other_income::numeric(14,2),
    'expenses', f.expenses::numeric(14,2), 'approved', f.approved_remittance::numeric(14,2),
    'available', f.available::numeric(14,2), 'pending', f.pending_remittance::numeric(14,2),
    'cap', f.available_to_remit::numeric(14,2),
    'hq_total', v_hq::numeric(14,2), 'owner_net', (f.approved_remittance - v_hq)::numeric(14,2),
    'month_institution', m.inst_sum::numeric(14,2), 'month_institution_count', m.inst_n,
    'month_hq', m.hq_sum::numeric(14,2), 'month_hq_count', m.hq_n,
    'month_total', (m.inst_sum + m.hq_sum)::numeric(14,2),
    'month_income', v_inc.s::numeric(14,2), 'month_income_count', v_inc.n);
end $$;

-- Super Admin overview: owner's net per institution and one TOTAL row (institution_id null). All time.
create or replace function owner_net_overview()
returns table (institution_id uuid, received numeric, hq_expenses numeric, net numeric)
language sql stable security invoker set search_path = public as $$
  select f.institution_id, sum(f.approved_remittance)::numeric(14,2), sum(f.hq_expenses)::numeric(14,2), sum(f.owner_net)::numeric(14,2)
    from v_institution_financials f
   group by rollup (f.institution_id)
   order by f.institution_id nulls first;
$$;

revoke all on function finance_entries(uuid, text, date, uuid, text, int, int), finance_summary(uuid, date), owner_net_overview() from public, anon;
grant execute on function finance_entries(uuid, text, date, uuid, text, int, int), finance_summary(uuid, date), owner_net_overview() to authenticated;

-- 026 + finance.hq_expenses / owner_net, year.hq_expenses and months[].hq_expenses.
create or replace function institution_view(p_inst uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  with d as (
    select (now() at time zone 'Asia/Dhaka')::date as today,
           date_trunc('year', now() at time zone 'Asia/Dhaka')::date as year_start,
           date_trunc('month', now() at time zone 'Asia/Dhaka')::date as this_month
  ),
  i as (select * from institutions where id = p_inst),
  ov as materialized (select student_overview(p_inst) as o from i),
  mo as materialized (select r.month, r.collections, r.expenses, r.hq_expenses from i, d,
          report_monthly(d.year_start, (d.year_start + interval '11 months')::date, p_inst) r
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
    'year', (select jsonb_build_object('collections', t.collections, 'payments_count', t.payments_count, 'other_income', t.other_income,
        'expenses', t.expenses, 'hq_expenses', t.hq_expenses, 'approved', t.approved_remittance, 'new_students', t.new_students)
      from institution_period_totals(d.year_start, d.today, i.id) t),
    'finance', (select jsonb_build_object('available', f.available, 'pending', f.pending_remittance,
        'received', f.approved_remittance, 'hq_expenses', f.hq_expenses, 'owner_net', f.owner_net)
      from v_institution_financials f where f.institution_id = i.id),
    'pending_count', (select count(*) from remittance_submissions r where r.institution_id = i.id and r.status = 'pending'),
    'months', (select jsonb_agg(jsonb_build_object('month', to_char(mo.month, 'YYYY-MM'),
        'collections', mo.collections, 'expenses', mo.expenses, 'hq_expenses', mo.hq_expenses,
        'approved', coalesce(mr.approved, 0)) order by mo.month)
      from mo left join v_monthly_remittance mr on mr.institution_id = i.id and mr.month = mo.month)
  )
  from i cross join d;
$$;
revoke all on function institution_view(uuid) from public, anon;
grant execute on function institution_view(uuid) to authenticated;
