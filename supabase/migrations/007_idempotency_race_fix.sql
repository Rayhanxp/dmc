-- Found by the real-Postgres concurrency test: parallel retries with one client_request_id.
-- The idempotency check must be repeated AFTER the lock is held, otherwise the loser of the race
-- hits the UNIQUE constraint (or "no_dues") instead of getting the winner's payment back.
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

  select id into v_existing from payments where institution_id = v_inst and client_request_id = p_request_id;
  if found then return v_existing; end if;

  if not exists (select 1 from students where id = p_student and institution_id = v_inst and status = 'active') then
    raise exception 'student_not_found';
  end if;

  -- serialise payments for this student
  perform 1 from fee_obligations where institution_id = v_inst and student_id = p_student for update;

  -- re-check: a parallel call with the same request id may have committed while we waited for the lock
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

-- record_income has no lock; a parallel duplicate must return the first row instead of failing.
create or replace function record_income(p_source text, p_amount numeric, p_date date, p_desc text, p_request_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_inst uuid := my_institution_id(); v_id uuid;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then raise exception 'invalid_amount'; end if;
  if p_date > (now() at time zone 'Asia/Dhaka')::date then raise exception 'future_date'; end if;
  select id into v_id from other_incomes where institution_id = v_inst and client_request_id = p_request_id;
  if found then return v_id; end if;
  begin
    insert into other_incomes (institution_id, source, amount, income_date, description, client_request_id, created_by)
    values (v_inst, trim(p_source), p_amount, p_date, nullif(trim(p_desc), ''), p_request_id, auth.uid()) returning id into v_id;
  exception when unique_violation then
    select id into v_id from other_incomes where institution_id = v_inst and client_request_id = p_request_id;
    return v_id;
  end;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'record_income', 'other_income', v_id::text, jsonb_build_object('amount', p_amount, 'source', trim(p_source)));
  return v_id;
end $$;

revoke all on function record_payment(uuid, numeric, payment_method, text, uuid), record_income(text, numeric, date, text, uuid) from public, anon;
grant execute on function record_payment(uuid, numeric, payment_method, text, uuid), record_income(text, numeric, date, text, uuid) to authenticated;
