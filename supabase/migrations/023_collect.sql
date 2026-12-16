-- 023: fee collection (PR 5.3a) — pay all / chosen months and fees / a partial amount (oldest first), receipt data for
--      the two-copy voucher, void with a written reason, and read-only data for the collect page and the statement.
--      Plan: docs/plans/phase-5-3-collect.md (§6 O6) and docs/plans/phase-5-institution.md §4ক (voucher Variant B).
--
-- Run after 022c. Nothing here needs to run alone. Applied migrations are not edited: record_payment changes its
-- signature (dropped and re-created), void_payment is replaced with the same signature.
--
-- Rules:
--   * Every taka goes through record_payment (SECURITY DEFINER): the student row (FOR SHARE) and all of the student's
--     obligations (FOR UPDATE) are locked first, so two payments, or a payment and a waiver (022b), can never take the
--     same taka.
--   * Idempotent: one client_request_id = one payment (unique since 004; re-checked after the lock, as in 007).
--   * What is owed = due − confirmed payments − waivers (v_obligation_balances, 022b): waived amounts are never paid.
--   * p_obligations = the months/fees the admin ticked (null = everything owed). The amount may be less than their total
--     (partial); it is spread oldest month first. More than the ticked total is refused (no overpayment, no credit).
--   * The same amount for the same student within 2 minutes is refused as 'possible_duplicate' unless the admin
--     confirms (p_allow_repeat) — a second click with a NEW request id, e.g. after a page reload.
--   * Payment date is always now (Asia/Dhaka on the receipt); no back-dating in v1.
--   * The receipt prints what was true when it was paid: dues before the payment, class/section/roll. These are
--     written once with the payment and can never change (trigger). Payments made before 023 have no snapshot.
--   * Void = status 'voided' with a reason of 10–300 characters (was ≥ 5). Nothing is deleted; balances count
--     confirmed payments only, so the months are owed again at once. Blocked when the money is already committed (005).
--   * Only active students (inactive / graduated collection is 5.3b).

-- ───────────────────────── receipt snapshot on payments ─────────────────────────
alter table payments
  add column dues_before numeric(12,2),
  add column student_class text,
  add column student_section text,
  add column student_roll int,
  add constraint payments_dues_before_ck check (dues_before is null or dues_before >= amount);

create or replace function _payment_snapshot_guard() returns trigger language plpgsql as $$
begin
  if (new.dues_before, new.student_class, new.student_section, new.student_roll)
     is distinct from (old.dues_before, old.student_class, old.student_section, old.student_roll) then
    raise exception 'payment fields are immutable';
  end if;
  return new;
end $$;
create trigger payments_snapshot_guard before update on payments for each row execute function _payment_snapshot_guard();
revoke all on function _payment_snapshot_guard() from public, anon, authenticated;

-- The 2-minute repeat check reads the student's latest payments.
create index if not exists payments_student_paid_idx on payments (institution_id, student_id, paid_at desc);

-- ───────────────────────── record_payment ─────────────────────────
drop function record_payment(uuid, numeric, payment_method, text, uuid, text);
create function record_payment(
  p_student uuid, p_amount numeric, p_method payment_method, p_note text, p_request_id uuid,
  p_reference text default null, p_obligations uuid[] default null, p_allow_repeat boolean default false
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := _my_inst_or_forbid();
  v_existing uuid; v_id uuid; v_year int; v_no int; v_prefix text; v_receipt text;
  v_left numeric(12,2) := p_amount; v_total numeric(12,2); v_chosen numeric(12,2); v_take numeric(12,2);
  v_note text; v_ref text; v_st record; r record; v_n int := 0;
begin
  if p_request_id is null then raise exception 'invalid_request'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) or p_amount > 99999999.99 then
    raise exception 'invalid_amount';
  end if;
  if p_method is null then raise exception 'invalid_method'; end if;
  v_note := nullif(trim(coalesce(p_note, '')), '');
  if v_note is not null and length(v_note) > 300 then raise exception 'note_too_long'; end if;
  v_ref := nullif(trim(coalesce(p_reference, '')), '');
  if v_ref is not null and length(v_ref) > 60 then raise exception 'reference_too_long'; end if;
  if p_obligations is not null and (cardinality(p_obligations) = 0 or cardinality(p_obligations) > 500) then
    raise exception 'invalid_selection';
  end if;

  select id into v_existing from payments where institution_id = v_inst and client_request_id = p_request_id;
  if found then return v_existing; end if;

  -- Locks: the student row FOR SHARE (a status change, class change or backfill — all FOR UPDATE — waits, so the
  -- student is still active and the month list is complete), then all of the student's obligations FOR UPDATE (as the
  -- 022b waiver does), so two payments, or a payment and a waiver, run one after the other. FOR SHARE and not FOR
  -- UPDATE: a waiver holding the obligations needs FOR KEY SHARE on the student for its foreign key; FOR UPDATE here
  -- deadlocked with it (found by the concurrency test, C15).
  select s.id, s.status, s.section, s.roll, c.name as class_name into v_st
    from students s left join classes c on c.id = s.class_id
   where s.id = p_student and s.institution_id = v_inst for share of s;
  if not found or v_st.status <> 'active' then raise exception 'student_not_found'; end if;
  perform 1 from fee_obligations where institution_id = v_inst and student_id = p_student for update;

  select id into v_existing from payments where institution_id = v_inst and client_request_id = p_request_id;
  if found then return v_existing; end if;

  select coalesce(sum(amount_outstanding), 0) into v_total
    from v_obligation_balances where institution_id = v_inst and student_id = p_student and amount_outstanding > 0;
  if v_total = 0 then raise exception 'no_dues'; end if;

  if p_obligations is null then
    v_chosen := v_total;
  else
    -- Every ticked item must be this student's and still owed (a stale page is refused, never silently changed).
    if exists (select 1 from unnest(p_obligations) x(id)
                where not exists (select 1 from v_obligation_balances b where b.obligation_id = x.id and b.institution_id = v_inst
                                     and b.student_id = p_student and b.amount_outstanding > 0))
       or cardinality(p_obligations) <> (select count(distinct x) from unnest(p_obligations) x) then
      raise exception 'invalid_selection';
    end if;
    select coalesce(sum(amount_outstanding), 0) into v_chosen
      from v_obligation_balances where obligation_id = any(p_obligations);
  end if;
  if p_amount > v_chosen then raise exception 'overpayment'; end if;

  if not coalesce(p_allow_repeat, false) and exists (
       select 1 from payments where institution_id = v_inst and student_id = p_student and status = 'confirmed'
          and amount = p_amount and paid_at > now() - interval '2 minutes') then
    raise exception 'possible_duplicate';
  end if;

  v_year := extract(year from now() at time zone 'Asia/Dhaka');
  insert into receipt_counters (institution_id, year, last_no) values (v_inst, v_year, 1)
  on conflict (institution_id, year) do update set last_no = receipt_counters.last_no + 1
  returning last_no into v_no;
  select split_part(code, '-', 1) into v_prefix from institutions where id = v_inst;
  v_receipt := v_prefix || '-' || v_year || '-' || lpad(v_no::text, 6, '0');

  insert into payments (institution_id, student_id, receipt_no, amount, method, note, reference, client_request_id, created_by,
                        dues_before, student_class, student_section, student_roll)
  values (v_inst, p_student, v_receipt, p_amount, p_method, v_note, v_ref, p_request_id, auth.uid(),
          v_total, v_st.class_name, v_st.section, v_st.roll)
  returning id into v_id;

  for r in
    select b.obligation_id, b.amount_outstanding
      from v_obligation_balances b join fee_obligations o on o.id = b.obligation_id
     where b.institution_id = v_inst and b.student_id = p_student and b.amount_outstanding > 0
       and (p_obligations is null or b.obligation_id = any(p_obligations))
     order by b.period, o.created_at, b.obligation_id
  loop
    exit when v_left = 0;
    v_take := least(v_left, r.amount_outstanding);
    insert into payment_allocations (institution_id, payment_id, obligation_id, amount) values (v_inst, v_id, r.obligation_id, v_take);
    v_left := v_left - v_take; v_n := v_n + 1;
  end loop;
  if v_left <> 0 then raise exception 'allocation_failed'; end if; -- cannot happen after the checks above; never half-save

  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'record_payment', 'payment', v_id::text, jsonb_strip_nulls(jsonb_build_object(
    'receipt_no', v_receipt, 'amount', p_amount, 'method', p_method, 'reference', v_ref, 'student_id', p_student,
    'items', v_n, 'chosen', case when p_obligations is not null then true end,
    'repeat', case when coalesce(p_allow_repeat, false) then true end)));
  return v_id;
end $$;
revoke all on function record_payment(uuid, numeric, payment_method, text, uuid, text, uuid[], boolean) from public, anon;
grant execute on function record_payment(uuid, numeric, payment_method, text, uuid, text, uuid[], boolean) to authenticated;

-- ───────────────────────── void_payment (reason ≥ 10) ─────────────────────────
create or replace function void_payment(p_payment uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v_status payment_status; v_amt numeric; v_free numeric; v_receipt text;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if length(v_reason) < 10 then raise exception 'reason_too_short'; end if;
  if length(v_reason) > 300 then raise exception 'reason_too_long'; end if;
  perform _lock_institution(v_inst);
  select status, amount, receipt_no into v_status, v_amt, v_receipt from payments where id = p_payment and institution_id = v_inst for update;
  if not found then raise exception 'payment_not_found'; end if;
  if v_status = 'voided' then raise exception 'already_voided'; end if;
  select available_to_remit into v_free from _financials(v_inst);
  if v_free - v_amt < 0 then raise exception 'funds_committed'; end if;
  update payments set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = v_reason where id = p_payment;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'void_payment', 'payment', p_payment::text,
          jsonb_build_object('reason', v_reason, 'receipt_no', v_receipt, 'amount', v_amt));
end $$;

-- ───────────────────────── collect page: one student, everything owed ─────────────────────────
-- Read-only, RLS decides (security invoker). One call per page; bounded by one student (≤ 5 years of months).
create function collect_options(p_student uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  with s as (select * from students where id = p_student),
  -- Same arithmetic as v_obligation_balances (due − confirmed payments − waivers), written per obligation so the
  -- student filter reaches the index: joining the grouped view scanned the whole institution (load test, 6,000 students: 165 ms → 3 ms).
  ob as (
    select o.id, o.period, o.amount_due, o.created_at, ft.name, ft.name_bn, ft.frequency,
           coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
                      where a.obligation_id = o.id), 0)::numeric(12,2) as amount_paid,
           coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0)::numeric(12,2) as amount_waived
      from s join fee_obligations o on o.institution_id = s.institution_id and o.student_id = s.id
      join fee_assignments fa on fa.id = o.assignment_id join fee_types ft on ft.id = fa.fee_type_id),
  b as (select ob.*, (ob.amount_due - ob.amount_paid - ob.amount_waived)::numeric(12,2) as amount_outstanding from ob)
  select jsonb_build_object(
    'student', jsonb_build_object('id', s.id, 'code', s.student_code, 'name', s.full_name, 'status', s.status,
       'class_name', c.name, 'class_name_bn', c.name_bn, 'section', s.section, 'roll', s.roll),
    'totals', (select jsonb_build_object('due', coalesce(sum(amount_due), 0)::numeric(14,2)::text, 'paid', coalesce(sum(amount_paid), 0)::numeric(14,2)::text,
        'waived', coalesce(sum(amount_waived), 0)::numeric(14,2)::text,
        'outstanding', coalesce(sum(amount_outstanding) filter (where amount_outstanding > 0), 0)::numeric(14,2)::text) from b),
    'this_month', jsonb_build_object('month', _this_month(), 'state', (
        select case when count(*) = 0 then 'none' when sum(amount_outstanding) <= 0 then 'paid'
                    when sum(amount_paid) > 0 then 'part' else 'due' end
          from b where period = _this_month() and frequency = 'monthly')),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'period', period, 'name', name, 'name_bn', name_bn,
        'frequency', frequency, 'due', amount_due::text, 'paid', amount_paid::text, 'waived', amount_waived::text, 'outstanding', amount_outstanding::text)
        order by period, created_at, id)
      from b where amount_outstanding > 0), '[]'))
  from s left join classes c on c.id = s.class_id;
$$;
revoke all on function collect_options(uuid) from public, anon;
grant execute on function collect_options(uuid) to authenticated;

-- ───────────────────────── receipt (voucher) data ─────────────────────────
-- SECURITY DEFINER only to print the collector's name ("Received by"): profiles RLS shows a user only their own row.
-- Access is checked here exactly like RLS: the payment's institution, or the Super Admin.
create function receipt_data(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  select jsonb_build_object(
    'id', p.id, 'receipt_no', p.receipt_no, 'amount', p.amount::text, 'method', p.method, 'reference', p.reference, 'note', p.note,
    'paid_at', p.paid_at, 'status', p.status, 'void_reason', p.void_reason, 'voided_at', p.voided_at,
    'voided_by', vb.full_name, 'received_by', cb.full_name,
    'dues_before', p.dues_before::text, 'dues_after', (p.dues_before - p.amount)::text,
    'institution', jsonb_build_object('name', i.name, 'name_bn', i.name_bn, 'code', i.code, 'address', i.address, 'phone', i.phone, 'eiin', i.eiin),
    'student', jsonb_build_object('id', s.id, 'code', s.student_code, 'name', s.full_name,
       'class_name', coalesce(p.student_class, c.name), 'section', case when p.dues_before is not null then p.student_section else s.section end,
       'roll', case when p.dues_before is not null then p.student_roll else s.roll end),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'name_bn', l.name_bn, 'frequency', l.frequency,
        'period', l.period, 'amount', l.amount::text, 'settled', l.settled) order by l.period, l.created_at, l.obligation_id)
      from (select a.obligation_id, a.amount, o.period, o.created_at, ft.name, ft.name_bn, ft.frequency,
                   -- settled by the time of this payment: everything paid on it up to this payment, plus waivers
                   (select coalesce(sum(a2.amount), 0) from payment_allocations a2 join payments p2 on p2.id = a2.payment_id
                     where a2.obligation_id = o.id and (p2.id = p.id or (p2.status = 'confirmed' and p2.created_at < p.created_at)))
                   + (select coalesce(sum(w.amount), 0) from fee_waivers w where w.obligation_id = o.id and w.created_at < p.created_at)
                   >= o.amount_due as settled
              from payment_allocations a join fee_obligations o on o.id = a.obligation_id
              join fee_assignments fa on fa.id = o.assignment_id join fee_types ft on ft.id = fa.fee_type_id
             where a.payment_id = p.id) l), '[]'))
  into v
  from payments p
  join institutions i on i.id = p.institution_id
  join students s on s.id = p.student_id
  left join classes c on c.id = s.class_id
  left join profiles cb on cb.id = p.created_by
  left join profiles vb on vb.id = p.voided_by
  where p.id = p_id and (p.institution_id = my_institution_id() or is_super_admin());
  return v; -- null = not found / not yours
end $$;
revoke all on function receipt_data(uuid) from public, anon;
grant execute on function receipt_data(uuid) to authenticated;

-- ───────────────────────── student statement (PDF) ─────────────────────────
-- Read-only, RLS decides. Every charge with paid / waived / owed, and every payment. Bounded per student; capped at
-- 600 rows each with a "more" flag (5 years × a few categories stays far below).
create function student_statement(p_id uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  with s as (select * from students where id = p_id),
  -- Same arithmetic as v_obligation_balances (due − confirmed payments − waivers), written per obligation so the
  -- student filter reaches the index: joining the grouped view scanned the whole institution (load test, 6,000 students: 165 ms → 3 ms).
  ob as (
    select o.id, o.period, o.amount_due, o.created_at, ft.name, ft.name_bn, ft.frequency,
           coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
                      where a.obligation_id = o.id), 0)::numeric(12,2) as amount_paid,
           coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0)::numeric(12,2) as amount_waived
      from s join fee_obligations o on o.institution_id = s.institution_id and o.student_id = s.id
      join fee_assignments fa on fa.id = o.assignment_id join fee_types ft on ft.id = fa.fee_type_id),
  b as (select ob.*, (ob.amount_due - ob.amount_paid - ob.amount_waived)::numeric(12,2) as amount_outstanding from ob),
  pay as (select p.* from s join payments p on p.institution_id = s.institution_id and p.student_id = s.id)
  select jsonb_build_object(
    'institution', (select jsonb_build_object('name', i.name, 'name_bn', i.name_bn, 'code', i.code, 'address', i.address, 'phone', i.phone, 'eiin', i.eiin)
                      from institutions i where i.id = s.institution_id),
    'student', jsonb_build_object('id', s.id, 'code', s.student_code, 'name', s.full_name, 'status', s.status,
       'class_name', c.name, 'section', s.section, 'roll', s.roll, 'admitted_on', s.admitted_on,
       'guardian_name', s.guardian_name, 'guardian_phone', s.guardian_phone),
    'totals', (select jsonb_build_object('due', coalesce(sum(amount_due), 0)::numeric(14,2)::text, 'paid', coalesce(sum(amount_paid), 0)::numeric(14,2)::text,
        'waived', coalesce(sum(amount_waived), 0)::numeric(14,2)::text,
        'outstanding', coalesce(sum(amount_outstanding) filter (where amount_outstanding > 0), 0)::numeric(14,2)::text) from b),
    'charges', coalesce((select jsonb_agg(jsonb_build_object('period', period, 'name', name, 'name_bn', name_bn, 'frequency', frequency,
        'due', amount_due::text, 'paid', amount_paid::text, 'waived', amount_waived::text, 'outstanding', amount_outstanding::text) order by period, created_at, id)
      from (select * from b order by period, created_at, id limit 600) x), '[]'),
    'charges_more', (select count(*) > 600 from b),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('receipt_no', receipt_no, 'paid_at', paid_at, 'amount', amount::text, 'method', method,
        'reference', reference, 'status', status, 'void_reason', void_reason) order by paid_at, id)
      from (select * from pay order by paid_at, id limit 600) y), '[]'),
    'payments_more', (select count(*) > 600 from pay),
    'today', _today())
  from s left join classes c on c.id = s.class_id;
$$;
revoke all on function student_statement(uuid) from public, anon;
grant execute on function student_statement(uuid) to authenticated;
