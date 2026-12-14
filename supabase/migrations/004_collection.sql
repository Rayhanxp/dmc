-- Phase 4: obligations, payments, allocations, receipts. All writes via SECURITY DEFINER functions.
create type payment_method as enum ('cash', 'bkash', 'nagad', 'bank', 'other');
create type payment_status as enum ('confirmed', 'voided');

create table fee_obligations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id),
  assignment_id uuid not null references fee_assignments(id),
  student_id uuid not null,
  period date not null check (period = date_trunc('month', period)::date),
  amount_due numeric(12,2) not null check (amount_due > 0),
  created_at timestamptz not null default now(),
  unique (assignment_id, period),               -- no duplicate obligation per month
  unique (id, institution_id),
  foreign key (student_id, institution_id) references students (id, institution_id)
);
create index on fee_obligations (institution_id, student_id, period);

create table receipt_counters (
  institution_id uuid not null references institutions(id),
  year int not null,
  last_no int not null default 0,
  primary key (institution_id, year)
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id),
  student_id uuid not null,
  receipt_no text not null,
  amount numeric(12,2) not null check (amount > 0),
  method payment_method not null,
  note text,
  paid_at timestamptz not null default now(),
  status payment_status not null default 'confirmed',
  client_request_id uuid not null,
  created_by uuid not null references profiles(id),
  voided_at timestamptz,
  voided_by uuid references profiles(id),
  void_reason text,
  created_at timestamptz not null default now(),
  unique (institution_id, receipt_no),
  unique (institution_id, client_request_id),   -- idempotency: double click = one payment
  unique (id, institution_id),
  foreign key (student_id, institution_id) references students (id, institution_id),
  check ((status = 'voided') = (voided_at is not null and void_reason is not null))
);
create index on payments (institution_id, paid_at desc);
create index on payments (institution_id, student_id);

create table payment_allocations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  payment_id uuid not null,
  obligation_id uuid not null,
  amount numeric(12,2) not null check (amount > 0),
  foreign key (payment_id, institution_id) references payments (id, institution_id),
  foreign key (obligation_id, institution_id) references fee_obligations (id, institution_id)
);
create index on payment_allocations (obligation_id);
create index on payment_allocations (payment_id);

-- Immutability: ledger rows can never be deleted; payments may only move confirmed -> voided.
create or replace function ledger_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'ledger rows cannot be deleted'; end if;
  if tg_table_name = 'payments' then
    if old.status = 'voided' then raise exception 'voided payment is final'; end if;
    if (new.id, new.institution_id, new.student_id, new.receipt_no, new.amount, new.method, new.paid_at, new.client_request_id, new.created_by)
       is distinct from
       (old.id, old.institution_id, old.student_id, old.receipt_no, old.amount, old.method, old.paid_at, old.client_request_id, old.created_by)
    then raise exception 'payment fields are immutable'; end if;
  else
    raise exception '% rows are immutable', tg_table_name;
  end if;
  return new;
end $$;
create trigger payments_guard before update or delete on payments for each row execute function ledger_guard();
create trigger alloc_guard before update or delete on payment_allocations for each row execute function ledger_guard();
create trigger oblig_guard before update or delete on fee_obligations for each row execute function ledger_guard();

-- Balances are derived from confirmed payments only (no stored counter to drift).
create view v_obligation_balances with (security_invoker = true) as
select o.id as obligation_id, o.institution_id, o.student_id, o.assignment_id, o.period, o.amount_due,
       coalesce(sum(a.amount) filter (where p.status = 'confirmed'), 0)::numeric(12,2) as amount_paid,
       (o.amount_due - coalesce(sum(a.amount) filter (where p.status = 'confirmed'), 0))::numeric(12,2) as amount_outstanding
from fee_obligations o
left join payment_allocations a on a.obligation_id = o.id
left join payments p on p.id = a.payment_id
group by o.id;

-- Obligation generation (idempotent). Monthly: every month in range up to p_month. One-time: its start month.
create or replace function _generate_obligations(p_month date, p_institution uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  insert into fee_obligations (institution_id, assignment_id, student_id, period, amount_due)
  select fa.institution_id, fa.id, fa.student_id, m.period, fa.amount
  from fee_assignments fa
  join fee_types ft on ft.id = fa.fee_type_id
  join students s on s.id = fa.student_id and s.status = 'active'
  join institutions i on i.id = fa.institution_id and i.status = 'active'
  cross join lateral (
    select gs::date as period
    from generate_series(fa.start_month, least(coalesce(fa.end_month, p_month), p_month), interval '1 month') gs
    where ft.frequency = 'monthly'
    union all
    select fa.start_month where ft.frequency = 'one_time' and fa.start_month <= p_month
  ) m
  where fa.is_active and (p_institution is null or fa.institution_id = p_institution)
  on conflict (assignment_id, period) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create or replace function generate_my_obligations() returns int
language plpgsql security definer set search_path = public as $$
declare v uuid := my_institution_id();
begin
  if v is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return _generate_obligations((date_trunc('month', now() at time zone 'Asia/Dhaka'))::date, v);
end $$;

create or replace function record_payment(
  p_student uuid, p_amount numeric, p_method payment_method, p_note text, p_request_id uuid
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := my_institution_id();
  v_existing uuid; v_id uuid; v_year int; v_no int; v_prefix text; v_receipt text;
  v_left numeric(12,2) := p_amount; v_total numeric(12,2); r record; v_take numeric(12,2);
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then raise exception 'invalid_amount'; end if;

  -- idempotency: same request id returns the same payment
  select id into v_existing from payments where institution_id = v_inst and client_request_id = p_request_id;
  if found then return v_existing; end if;

  if not exists (select 1 from students where id = p_student and institution_id = v_inst and status = 'active') then
    raise exception 'student_not_found';
  end if;

  -- lock this student's open obligations so concurrent payments cannot over-allocate
  perform 1 from fee_obligations where institution_id = v_inst and student_id = p_student for update;

  select coalesce(sum(amount_outstanding), 0) into v_total
  from v_obligation_balances where institution_id = v_inst and student_id = p_student and amount_outstanding > 0;
  if v_total = 0 then raise exception 'no_dues'; end if;
  if p_amount > v_total then raise exception 'overpayment'; end if;

  v_year := extract(year from now() at time zone 'Asia/Dhaka');
  insert into receipt_counters (institution_id, year, last_no) values (v_inst, v_year, 1)
  on conflict (institution_id, year) do update set last_no = receipt_counters.last_no + 1
  returning last_no into v_no;
  select split_part(code, '-', 1) into v_prefix from institutions where id = v_inst;
  v_receipt := v_prefix || '-' || v_year || '-' || lpad(v_no::text, 6, '0');

  insert into payments (institution_id, student_id, receipt_no, amount, method, note, client_request_id, created_by)
  values (v_inst, p_student, v_receipt, p_amount, p_method, nullif(trim(p_note), ''), p_request_id, auth.uid())
  returning id into v_id;

  for r in
    select obligation_id, amount_outstanding from v_obligation_balances
    where institution_id = v_inst and student_id = p_student and amount_outstanding > 0
    order by period, obligation_id
  loop
    exit when v_left = 0;
    v_take := least(v_left, r.amount_outstanding);
    insert into payment_allocations (institution_id, payment_id, obligation_id, amount) values (v_inst, v_id, r.obligation_id, v_take);
    v_left := v_left - v_take;
  end loop;

  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'record_payment', 'payment', v_id::text, jsonb_build_object('receipt_no', v_receipt, 'amount', p_amount, 'method', p_method));
  return v_id;
end $$;

create or replace function void_payment(p_payment uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_inst uuid := my_institution_id(); v_status payment_status;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_reason is null or length(trim(p_reason)) < 5 then raise exception 'reason_required'; end if;
  select status into v_status from payments where id = p_payment and institution_id = v_inst for update;
  if not found then raise exception 'payment_not_found'; end if;
  if v_status = 'voided' then raise exception 'already_voided'; end if;
  update payments set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason) where id = p_payment;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'void_payment', 'payment', p_payment::text, jsonb_build_object('reason', trim(p_reason)));
end $$;

-- RLS: read-only for clients; no insert/update/delete grants.
alter table fee_obligations enable row level security;
alter table payments enable row level security;
alter table payment_allocations enable row level security;
alter table receipt_counters enable row level security;
revoke all on fee_obligations, payments, payment_allocations, receipt_counters, v_obligation_balances from anon, authenticated;
grant select on fee_obligations, payments, payment_allocations, v_obligation_balances to authenticated;
create policy ob_sel on fee_obligations for select to authenticated using (is_super_admin() or institution_id = my_institution_id());
create policy pay_sel on payments for select to authenticated using (is_super_admin() or institution_id = my_institution_id());
create policy al_sel on payment_allocations for select to authenticated using (is_super_admin() or institution_id = my_institution_id());

revoke all on function _generate_obligations(date, uuid) from public, anon, authenticated;
revoke all on function generate_my_obligations(), record_payment(uuid, numeric, payment_method, text, uuid), void_payment(uuid, text) from public, anon;
grant execute on function generate_my_obligations(), record_payment(uuid, numeric, payment_method, text, uuid), void_payment(uuid, text) to authenticated;

-- Daily run at 00:05 Asia/Dhaka (18:05 UTC) when pg_cron exists (Supabase: enable the extension first).
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('kosh-generate-obligations', '5 18 * * *',
      $cmd$ select _generate_obligations((date_trunc('month', now() at time zone 'Asia/Dhaka'))::date) $cmd$);
  end if;
end $$;
