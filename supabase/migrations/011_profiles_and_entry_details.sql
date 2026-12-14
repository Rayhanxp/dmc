-- 011: institution profile, entry details (option গ), immutable institution code.
-- Run AFTER 001–010. Safe on an empty or populated database (no data is invented or rewritten).

-- ───────────────────────── Institutions: profile ─────────────────────────
-- "location" was always just the address. Renamed (views keep working; Postgres tracks columns by number).
alter table institutions rename column location to address;
alter table institutions
  add column name_bn text,
  add column phone text,
  add column eiin text,
  add column board_college_code text,   -- government / board code, NOT our internal code
  add column established_year int,
  add column status_reason text,
  add constraint institutions_code_format check (code ~ '^[A-Z]{2,5}-[0-9]{3}$'),
  add constraint institutions_eiin_format check (eiin is null or eiin ~ '^[0-9]{6}$'),
  add constraint institutions_board_code_format check (board_college_code is null or board_college_code ~ '^[0-9]{3,8}$'),
  add constraint institutions_phone_format check (phone is null or phone ~ '^\+?[0-9][0-9 -]{5,19}$'),
  add constraint institutions_year_range check (established_year is null or established_year between 1800 and 2100);
create unique index institutions_eiin_key on institutions (eiin) where eiin is not null;
create unique index institutions_board_code_key on institutions (board_college_code) where board_college_code is not null;

-- The code is printed on every receipt number (DMC-2026-000001). It must never change, whoever asks
-- (authenticated, service_role, table owner). Enforced by trigger, not by convention.
create or replace function institution_code_guard() returns trigger language plpgsql as $$
begin
  if new.code is distinct from old.code then
    raise exception 'institution code is immutable' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger institutions_code_immutable before update on institutions
  for each row execute function institution_code_guard();
revoke all on function institution_code_guard() from public;

-- create_institution: same audited path for the app and the bootstrap script. Address is required here.
drop function if exists create_institution(text, text, text);
create function create_institution(
  p_name text, p_code text, p_address text,
  p_name_bn text default null, p_phone text default null, p_eiin text default null,
  p_board_college_code text default null, p_established_year int default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not is_super_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(trim(coalesce(p_name, ''))) < 3 then raise exception 'name_required'; end if;
  if length(trim(coalesce(p_address, ''))) < 3 then raise exception 'address_required'; end if;
  insert into institutions (name, code, address, name_bn, phone, eiin, board_college_code, established_year)
  values (trim(p_name), upper(trim(p_code)), trim(p_address), nullif(trim(p_name_bn), ''), nullif(trim(p_phone), ''),
          nullif(trim(p_eiin), ''), nullif(trim(p_board_college_code), ''), p_established_year)
  returning id into v_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_id, 'create', 'institution', v_id::text, jsonb_strip_nulls(jsonb_build_object(
    'name', trim(p_name), 'code', upper(trim(p_code)), 'address', trim(p_address), 'name_bn', nullif(trim(p_name_bn), ''),
    'phone', nullif(trim(p_phone), ''), 'eiin', nullif(trim(p_eiin), ''), 'board_college_code', nullif(trim(p_board_college_code), ''),
    'established_year', p_established_year)));
  return v_id;
end $$;

-- Status change keeps an optional reason (Phase 4 UI will ask for it when deactivating).
drop function if exists set_institution_status(uuid, institution_status);
create function set_institution_status(p_id uuid, p_status institution_status, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_super_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update institutions set status = p_status, status_reason = nullif(trim(p_reason), '') where id = p_id;
  if not found then raise exception 'institution not found'; end if;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), p_id, 'status_change', 'institution', p_id::text,
          jsonb_strip_nulls(jsonb_build_object('status', p_status, 'reason', nullif(trim(p_reason), ''))));
end $$;

revoke all on function create_institution(text, text, text, text, text, text, text, int),
  set_institution_status(uuid, institution_status, text) from public, anon;
grant execute on function create_institution(text, text, text, text, text, text, text, int),
  set_institution_status(uuid, institution_status, text) to authenticated;

-- ───────────────────────── Students: archive reason ─────────────────────────
alter table students
  add column status_reason text,
  add column status_changed_at timestamptz,
  add constraint students_status_reason_len check (status_reason is null or length(trim(status_reason)) between 3 and 300);
create or replace function student_status_stamp() returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status then new.status_changed_at := now(); end if;
  return new;
end $$;
create trigger students_status_stamp before update on students for each row execute function student_status_stamp();

-- ───────────────────────── Entry details ─────────────────────────
alter table payments add column reference text,
  add constraint payments_reference_len check (reference is null or length(reference) between 1 and 60);
alter table expenses add column method payment_method;
alter table remittance_submissions
  add column ps_no text,
  add column period date,                 -- which month the money belongs to (first day of month)
  add column method payment_method,
  add column paid_on date,                -- date the money was actually sent
  add column reference text,              -- bank / bKash transaction reference
  add constraint rem_period_month check (period is null or period = date_trunc('month', period)::date),
  add constraint rem_reference_len check (reference is null or length(reference) between 3 and 60);

-- PS numbers for any rows that already exist, in submission order (per institution).
update remittance_submissions r set ps_no = 'PS-' || lpad(x.n::text, 4, '0')
from (select id, row_number() over (partition by institution_id order by submitted_at, id) n from remittance_submissions) x
where x.id = r.id and r.ps_no is null;
alter table remittance_submissions alter column ps_no set not null;
alter table remittance_submissions add constraint rem_ps_no_key unique (institution_id, ps_no);

-- One reference can be claimed only once per institution while it is pending or approved
-- (a rejected submission frees it so the admin can correct and resubmit).
create unique index rem_reference_active_key on remittance_submissions
  (institution_id, lower(regexp_replace(reference, '\s', '', 'g')))
  where reference is not null and status <> 'rejected';

-- The new detail columns are written once, by the functions below, and never changed.
create or replace function entry_detail_guard() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'payments' then
    if new.reference is distinct from old.reference then raise exception 'payment fields are immutable'; end if;
  elsif tg_table_name = 'expenses' then
    if new.method is distinct from old.method then raise exception 'entry fields are immutable'; end if;
  elsif tg_table_name = 'remittance_submissions' then
    if (new.ps_no, new.period, new.method, new.paid_on, new.reference) is distinct from
       (old.ps_no, old.period, old.method, old.paid_on, old.reference) then
      raise exception 'submission fields are immutable';
    end if;
  end if;
  return new;
end $$;
create trigger payments_detail_guard before update on payments for each row execute function entry_detail_guard();
create trigger expenses_detail_guard before update on expenses for each row execute function entry_detail_guard();
create trigger rem_detail_guard before update on remittance_submissions for each row execute function entry_detail_guard();
revoke all on function entry_detail_guard(), student_status_stamp() from public;

-- record_payment (same body as 007) + optional reference.
drop function if exists record_payment(uuid, numeric, payment_method, text, uuid);
create function record_payment(
  p_student uuid, p_amount numeric, p_method payment_method, p_note text, p_request_id uuid, p_reference text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := my_institution_id();
  v_existing uuid; v_id uuid; v_year int; v_no int; v_prefix text; v_receipt text;
  v_left numeric(12,2) := p_amount; v_total numeric(12,2); r record; v_take numeric(12,2);
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then raise exception 'invalid_amount'; end if;

  select id into v_existing from payments where institution_id = v_inst and client_request_id = p_request_id;
  if found then return v_existing; end if;

  if not exists (select 1 from students where id = p_student and institution_id = v_inst and status = 'active') then
    raise exception 'student_not_found';
  end if;

  perform 1 from fee_obligations where institution_id = v_inst and student_id = p_student for update;

  select id into v_existing from payments where institution_id = v_inst and client_request_id = p_request_id;
  if found then return v_existing; end if;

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

  insert into payments (institution_id, student_id, receipt_no, amount, method, note, reference, client_request_id, created_by)
  values (v_inst, p_student, v_receipt, p_amount, p_method, nullif(trim(p_note), ''), nullif(trim(p_reference), ''), p_request_id, auth.uid())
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
  values (auth.uid(), v_inst, 'record_payment', 'payment', v_id::text, jsonb_strip_nulls(jsonb_build_object(
    'receipt_no', v_receipt, 'amount', p_amount, 'method', p_method, 'reference', nullif(trim(p_reference), ''))));
  return v_id;
end $$;

-- record_expense (same body as 005) + optional method.
drop function if exists record_expense(text, numeric, date, text, uuid);
create function record_expense(p_category text, p_amount numeric, p_date date, p_desc text, p_request_id uuid,
  p_method payment_method default null)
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
  insert into expenses (institution_id, category, amount, expense_date, description, method, client_request_id, created_by)
  values (v_inst, trim(p_category), p_amount, p_date, nullif(trim(p_desc), ''), p_method, p_request_id, auth.uid()) returning id into v_id;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'record_expense', 'expense', v_id::text, jsonb_strip_nulls(jsonb_build_object(
    'amount', p_amount, 'category', trim(p_category), 'method', p_method)));
  return v_id;
end $$;

-- submit_remittance (same cap rule as 005: amount ≤ Available − Pending) + PS number and payment details.
drop function if exists submit_remittance(numeric, text, uuid);
create function submit_remittance(p_amount numeric, p_note text, p_request_id uuid,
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
    where institution_id = v_inst and status <> 'rejected' and reference is not null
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

revoke all on function record_payment(uuid, numeric, payment_method, text, uuid, text),
  record_expense(text, numeric, date, text, uuid, payment_method),
  submit_remittance(numeric, text, uuid, date, payment_method, date, text) from public, anon;
grant execute on function record_payment(uuid, numeric, payment_method, text, uuid, text),
  record_expense(text, numeric, date, text, uuid, payment_method),
  submit_remittance(numeric, text, uuid, date, payment_method, date, text) to authenticated;
