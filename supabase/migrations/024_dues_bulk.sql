-- 024: dues and bulk work (PR 5.3b) — collect from inactive / graduated students, the /dues list, a class-wide waiver
--      and many "Previous balance" entries at once. Plan: docs/plans/phase-5-3-collect.md (§1, §2, §3ক, §8).
--
-- Run after 023. Nothing here needs to run alone. Applied migrations are not edited: record_payment, receipt_data and
-- add_opening_balance are replaced with the same signatures.
--
-- Rules:
--   * record_payment takes a student of any status. Paying never reactivates the student and never creates an
--     obligation; it settles what is already owed. The status at payment time is kept on the payment (immutable) and
--     shown on the receipt.
--   * /dues (dues_list): students who owe, one page, sorted by amount or oldest month; count and total for the whole
--     filter come from SQL (window). Month filter = what is still owed for that month only. dues_export: the same rows
--     for the CSV in one call.
--   * Class-wide waiver: one category, a month range, the students now in the class (section optional, any status).
--     Each owed month is waived in full (like the single waiver, 022b); paid months are skipped. Preview first; the
--     confirm repeats the preview total (p_expected_total) and is refused if anything changed. One transaction, one
--     audit row, idempotent per request id. Nothing is deleted.
--   * Many "Previous balance" entries (table or CSV): ≤ 500 rows, every row checked (student code, amount, one per
--     student, as 022b). All or nothing, idempotent per request id; audited per student (like a single entry) plus one
--     summary row.
--   * Bulk requests: bulk_requests stores each finished bulk request (id = request id) so a repeat returns the same
--     result. Append-only, written only by the functions here.
--   * Lock order (no deadlock with record_payment / waive_obligation): students one by one in id order; per student the
--     row FOR SHARE, then all of the student's obligations FOR UPDATE — the same statements record_payment uses.
--     Previous balance (single or bulk): the institution FOR NO KEY UPDATE first (never blocks a payment's foreign-key
--     check), then each student FOR UPDATE in id order.

-- ───────────────────────── status snapshot on payments ─────────────────────────
alter table payments add column student_status student_status;

create or replace function _payment_snapshot_guard() returns trigger language plpgsql as $$
begin
  if (new.dues_before, new.student_class, new.student_section, new.student_roll, new.student_status)
     is distinct from (old.dues_before, old.student_class, old.student_section, old.student_roll, old.student_status) then
    raise exception 'payment fields are immutable';
  end if;
  return new;
end $$;
revoke all on function _payment_snapshot_guard() from public, anon, authenticated;

-- ───────────────────────── record_payment: any status ─────────────────────────
create or replace function record_payment(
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
  -- month list is complete), then all of the student's obligations FOR UPDATE (as the
  -- 022b waiver does), so two payments, or a payment and a waiver, run one after the other. FOR SHARE and not FOR
  -- UPDATE: a waiver holding the obligations needs FOR KEY SHARE on the student for its foreign key; FOR UPDATE here
  -- deadlocked with it (found by the concurrency test, C15).
  select s.id, s.status, s.section, s.roll, c.name as class_name into v_st
    from students s left join classes c on c.id = s.class_id
   where s.id = p_student and s.institution_id = v_inst for share of s;
  -- 024: any status (an inactive or graduated student may still owe). Paying never reactivates the student and never
  -- creates an obligation; it only settles what is already owed.
  if not found then raise exception 'student_not_found'; end if;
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
                        dues_before, student_class, student_section, student_roll, student_status)
  values (v_inst, p_student, v_receipt, p_amount, p_method, v_note, v_ref, p_request_id, auth.uid(),
          v_total, v_st.class_name, v_st.section, v_st.roll, v_st.status)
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
    'repeat', case when coalesce(p_allow_repeat, false) then true end,
    'student_status', case when v_st.status <> 'active' then v_st.status end)));
  return v_id;
end $$;

-- ───────────────────────── receipt data: + status ─────────────────────────
create or replace function receipt_data(p_id uuid) returns jsonb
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
       'roll', case when p.dues_before is not null then p.student_roll else s.roll end,
       -- 024: the status when paid (snapshot); older payments show today's status.
       'status', coalesce(p.student_status, s.status), 'status_now', s.status),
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

-- ───────────────────────── bulk requests (idempotency + record) ─────────────────────────
create table bulk_requests (
  id uuid primary key,                       -- the client's request id
  institution_id uuid not null references institutions(id),
  kind text not null check (kind in ('class_waive', 'opening_bulk')),
  result jsonb not null,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);
create index bulk_requests_inst_idx on bulk_requests (institution_id, created_at desc);
create trigger bulk_requests_guard before update or delete on bulk_requests for each row execute function ledger_guard();
alter table bulk_requests enable row level security;
revoke all on bulk_requests from public, anon, authenticated;
grant select on bulk_requests to authenticated;
create policy bulk_requests_sel on bulk_requests for select to authenticated
  using ((select is_super_admin()) or institution_id = (select my_institution_id()));

-- Lock one student the way record_payment does: the row FOR SHARE, then all of the student's obligations FOR UPDATE.
create or replace function _lock_student_dues(p_inst uuid, p_student uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from students where id = p_student and institution_id = p_inst for share;
  perform 1 from fee_obligations where institution_id = p_inst and student_id = p_student for update;
end $$;
revoke all on function _lock_student_dues(uuid, uuid) from public, anon, authenticated;

-- ───────────────────────── /dues: students who owe ─────────────────────────
-- Read-only, RLS decides (security invoker). p_inst: null = the caller's institution (the Super Admin passes one).
-- Per-obligation outstanding is computed once for the institution (hash joins), then grouped per student; count,
-- total and oldest month for the whole filter come from window functions, so the page and its totals are one query.
-- Built as text and run with EXECUTE … USING (as student_list): each call is planned with its real values. As a plain
-- SQL function the generic plan guessed 1 student and chose a nested loop (≈ 1.6 s on 6,000 owing students); this way
-- it is a hash join (perf: docs/plans/performance-budget.md). $1 inst, $2 class, $3 section, $4 status, $5 month,
-- $6 limit, $7 offset. p_limit null = no limit (dues_export only; dues_list always passes 1–100).
create or replace function _dues_sql(p_class uuid, p_section text, p_status student_status, p_month date, p_sort text,
  p_paged boolean)
returns text language sql immutable set search_path = public as $$
  select 'with pa as (select a.obligation_id, sum(a.amount) as paid
           from payment_allocations a join payments p on p.id = a.payment_id and p.status = ''confirmed''
          where p.institution_id = $1 and a.institution_id = $1 group by a.obligation_id),
  wv as (select w.obligation_id, sum(w.amount) as waived from fee_waivers w where w.institution_id = $1
          group by w.obligation_id),
  d as (select o.student_id, sum(x.remaining) as outstanding, count(*) as items, min(o.period) as oldest
          from fee_obligations o left join pa on pa.obligation_id = o.id left join wv on wv.obligation_id = o.id
          cross join lateral (select o.amount_due - coalesce(pa.paid, 0) - coalesce(wv.waived, 0) as remaining) x
         where o.institution_id = $1 and x.remaining > 0'
    || case when p_month is not null then ' and o.period = $5' else '' end
    || ' group by o.student_id),
  f as (select s.id, s.student_code, s.full_name, s.class_id, s.section, s.roll, s.guardian_name, s.guardian_phone, s.status,
               d.outstanding, d.items, d.oldest, c.sort_order as c_order, c.name as c_name,
               count(*) over () as total, sum(d.outstanding) over () as total_due, min(d.oldest) over () as oldest_all
          from d join students s on s.id = d.student_id and s.institution_id = $1
          left join classes c on c.id = s.class_id
         where true'
    || case when p_class is not null then ' and s.class_id = $2' else '' end
    || case when p_section is not null then ' and s.section = $3' else '' end
    || case when p_status is not null then ' and s.status = $4' else '' end
    || ' order by ' || case when p_sort = 'oldest' then 'd.oldest, ' else '' end
    || 'd.outstanding desc, c.sort_order nulls last, c.name, s.section nulls last, s.roll nulls last, s.full_name, s.id'
    || case when p_paged then ' limit $6 offset $7' else ' limit $6' end || ')
  select f.id, f.student_code, f.full_name, f.class_id, f.section, f.roll, f.guardian_name, f.guardian_phone, f.status,
         f.outstanding::numeric(14,2), f.items::int, f.oldest, lp.paid_at, f.total, f.total_due::numeric(14,2), f.oldest_all
    from f
    left join lateral (select max(p.paid_at) as paid_at from payments p
                        where p.institution_id = $1 and p.student_id = f.id and p.status = ''confirmed'') lp on true
   order by ' || case when p_sort = 'oldest' then 'f.oldest, ' else '' end
    || 'f.outstanding desc, f.c_order nulls last, f.c_name, f.section nulls last, f.roll nulls last, f.full_name, f.id';
$$;
-- Builds text only (reads no data), so callers of dues_list/dues_export may run it, like _student_list_sql.
revoke all on function _dues_sql(uuid, text, student_status, date, text, boolean) from public, anon;
grant execute on function _dues_sql(uuid, text, student_status, date, text, boolean) to authenticated;

create function dues_list(
  p_class uuid default null, p_section text default null, p_status student_status default null, p_month date default null,
  p_sort text default 'amount', p_limit int default 50, p_offset int default 0, p_inst uuid default null
) returns table (id uuid, student_code text, full_name text, class_id uuid, section text, roll int, guardian_name text,
                 guardian_phone text, status student_status, outstanding numeric, due_items int, oldest_due date,
                 last_paid_at timestamptz, total bigint, total_due numeric, oldest_all date)
language plpgsql stable security invoker set search_path = public as $$
declare v_inst uuid := coalesce(p_inst, my_institution_id()); v_section text := nullif(trim(coalesce(p_section, '')), '');
  v_month date := date_trunc('month', p_month)::date;
begin
  if v_inst is null then return; end if;
  return query execute _dues_sql(p_class, v_section, p_status, v_month, p_sort, true)
    using v_inst, p_class, v_section, p_status, v_month,
          least(greatest(coalesce(p_limit, 50), 1), 100), greatest(coalesce(p_offset, 0), 0);
end $$;
revoke all on function dues_list(uuid, text, student_status, date, text, int, int, uuid) from public, anon;
grant execute on function dues_list(uuid, text, student_status, date, text, int, int, uuid) to authenticated;

-- The /dues CSV: the same rows and order as dues_list, all of them in ONE query (paging dues_list would recompute the
-- institution-wide balances for every page: ≈ 40 s for 6,000 rows). Returned as one jsonb value, so the API's row
-- limit does not cut it; at most p_max rows (≤ 20,000) plus 'more' = true when the filter has more.
create function dues_export(p_class uuid default null, p_section text default null, p_status student_status default null,
  p_month date default null, p_sort text default 'amount', p_inst uuid default null, p_max int default 20000)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare v_inst uuid := coalesce(p_inst, my_institution_id()); v_section text := nullif(trim(coalesce(p_section, '')), '');
  v_month date := date_trunc('month', p_month)::date; v_max int := least(greatest(coalesce(p_max, 20000), 1), 20000); v jsonb;
begin
  if v_inst is null then return jsonb_build_object('rows', '[]'::jsonb, 'more', false); end if;
  execute 'select jsonb_build_object(''rows'', coalesce(jsonb_agg(to_jsonb(r) - ''total'' - ''total_due'' - ''oldest_all'' - ''n''
             order by r.n) filter (where r.n <= $8), ''[]''), ''more'', count(*) > $8)
             from (select q.*, row_number() over () as n from (' || _dues_sql(p_class, v_section, p_status, v_month, p_sort, false)
          || ') q (id, student_code, full_name, class_id, section, roll, guardian_name, guardian_phone, status, outstanding,
                   due_items, oldest_due, last_paid_at, total, total_due, oldest_all)) r'
    into v using v_inst, p_class, v_section, p_status, v_month, v_max + 1, 0, v_max;
  return v;
end $$;
revoke all on function dues_export(uuid, text, student_status, date, text, uuid, int) from public, anon;
grant execute on function dues_export(uuid, text, student_status, date, text, uuid, int) to authenticated;

-- Sections in use (filters). Small, RLS decides.
create function student_sections(p_inst uuid default null) returns setof text
language sql stable security invoker set search_path = public as $$
  select distinct section from students
   where institution_id = coalesce(p_inst, my_institution_id()) and section is not null
   order by 1 limit 100;
$$;
revoke all on function student_sections(uuid) from public, anon;
grant execute on function student_sections(uuid) to authenticated;

-- ───────────────────────── class-wide waiver ─────────────────────────
-- What would be waived: every owed obligation of one category in [from, to] for the students now in the class
-- (section optional, any status). Shared by the preview and the confirm.
create or replace function _class_waiver_rows(p_inst uuid, p_class uuid, p_section text, p_fee uuid, p_from date, p_to date)
returns table (obligation_id uuid, student_id uuid, period date, amount_due numeric, remaining numeric)
language sql stable security definer set search_path = public as $$
  select o.id, o.student_id, o.period, o.amount_due,
         o.amount_due - coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id
                                   and p.status = 'confirmed' where a.obligation_id = o.id), 0)
                      - coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0)
    from students s
    join fee_obligations o on o.institution_id = s.institution_id and o.student_id = s.id
    join fee_assignments fa on fa.id = o.assignment_id
   where s.institution_id = p_inst and s.class_id = p_class
     and (p_section is null or s.section = p_section)
     and fa.fee_type_id = p_fee and o.period between p_from and p_to;
$$;
revoke all on function _class_waiver_rows(uuid, uuid, text, uuid, date, date) from public, anon, authenticated;

create or replace function _class_waiver_args(p_inst uuid, p_class uuid, p_fee uuid, p_from date, p_to date,
  out v_from date, out v_to date, out v_class text, out v_fee text)
language plpgsql stable security definer set search_path = public as $$
begin
  select name into v_class from classes where id = p_class and institution_id = p_inst;
  if not found then raise exception 'class_not_found'; end if;
  select name into v_fee from fee_types where id = p_fee and institution_id = p_inst;
  if not found then raise exception 'fee_not_found'; end if;
  if p_from is null or p_to is null then raise exception 'invalid_month'; end if;
  v_from := date_trunc('month', p_from)::date; v_to := date_trunc('month', p_to)::date;
  if v_to < v_from or v_to > v_from + interval '59 months' then raise exception 'invalid_range'; end if;
end $$;
revoke all on function _class_waiver_args(uuid, uuid, uuid, date, date) from public, anon, authenticated;

-- Preview (reads only): students, months, items, total; how many were skipped as already paid; part-paid items; and
-- the students (≤ 500) with their months and amount.
create function preview_class_waiver(p_class uuid, p_section text, p_fee uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); a record; v_section text := nullif(trim(coalesce(p_section, '')), ''); v jsonb;
begin
  a := _class_waiver_args(v_inst, p_class, p_fee, p_from, p_to);
  with r as (select * from _class_waiver_rows(v_inst, p_class, v_section, p_fee, a.v_from, a.v_to)),
  owed as (select * from r where remaining > 0),
  per as (select st.id, st.student_code, st.full_name, st.roll, st.section, st.status, count(*) as months, sum(owed.remaining) as amount
            from owed join students st on st.id = owed.student_id
           group by st.id, st.student_code, st.full_name, st.roll, st.section, st.status)
  select jsonb_build_object(
    'class', a.v_class, 'fee', a.v_fee, 'from', a.v_from, 'to', a.v_to, 'section', v_section,
    'students', (select count(*) from per),
    'months', (select count(distinct period) from owed),
    'items', (select count(*) from owed),
    'total', (select coalesce(sum(remaining), 0) from owed)::numeric(14,2)::text,
    'part_paid', (select count(*) from owed where remaining < amount_due),
    'skipped_paid', (select count(*) from r where remaining <= 0),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', student_code, 'name', full_name, 'roll', roll,
        'section', section, 'status', status, 'months', months, 'amount', amount::numeric(14,2)::text)
        order by section nulls last, roll nulls last, full_name, id)
      from (select * from per order by section nulls last, roll nulls last, full_name, id limit 500) x), '[]'),
    'rows_more', (select count(*) > 500 from per))
  into v;
  return v;
end $$;
revoke all on function preview_class_waiver(uuid, text, uuid, date, date) from public, anon;
grant execute on function preview_class_waiver(uuid, text, uuid, date, date) to authenticated;

create function waive_class(p_class uuid, p_section text, p_fee uuid, p_from date, p_to date, p_reason text,
  p_expected_total numeric, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); a record; v_section text := nullif(trim(coalesce(p_section, '')), '');
  v_reason text := _text(p_reason, 0, 300, 'reason'); v_done jsonb; st record; v_total numeric(14,2) := 0; v_items int := 0;
  v_students int := 0; v_result jsonb;
begin
  if p_request_id is null then raise exception 'invalid_request'; end if;
  if v_reason is null or length(v_reason) < 10 then raise exception 'reason_too_short'; end if;
  select result into v_done from bulk_requests where id = p_request_id and institution_id = v_inst and kind = 'class_waive';
  if found then return v_done; end if;
  a := _class_waiver_args(v_inst, p_class, p_fee, p_from, p_to);

  -- Lock every student who has something in range, one by one in id order (same order as any other bulk request).
  for st in select distinct r.student_id from _class_waiver_rows(v_inst, p_class, v_section, p_fee, a.v_from, a.v_to) r
             order by r.student_id loop
    perform _lock_student_dues(v_inst, st.student_id);
  end loop;
  select result into v_done from bulk_requests where id = p_request_id and institution_id = v_inst and kind = 'class_waive';
  if found then return v_done; end if;

  drop table if exists _cw;
  create temp table _cw on commit drop as
    select * from _class_waiver_rows(v_inst, p_class, v_section, p_fee, a.v_from, a.v_to) where remaining > 0;
  select coalesce(sum(remaining), 0), count(*), count(distinct student_id) into v_total, v_items, v_students from _cw;
  if v_items = 0 then raise exception 'nothing_to_waive'; end if;
  if p_expected_total is null or v_total <> p_expected_total then raise exception 'preview_changed'; end if;
  if v_items > 20000 then raise exception 'too_many_items'; end if;

  insert into fee_waivers (institution_id, obligation_id, student_id, amount, reason, created_by)
  select v_inst, obligation_id, student_id, remaining, v_reason, auth.uid() from _cw order by student_id, period;

  v_result := jsonb_build_object('students', v_students, 'items', v_items, 'total', v_total::text,
    'months', (select count(distinct period) from _cw));
  insert into bulk_requests (id, institution_id, kind, result, created_by) values (p_request_id, v_inst, 'class_waive', v_result, auth.uid());
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'class_fee_waive', 'class', p_class::text, jsonb_strip_nulls(jsonb_build_object('class', a.v_class, 'section', v_section, 'fee', a.v_fee,
    'from', a.v_from, 'to', a.v_to, 'students', v_students, 'items', v_items, 'total', v_total, 'reason', v_reason, 'request', p_request_id)));
  drop table _cw;
  return v_result;
end $$;
revoke all on function waive_class(uuid, text, uuid, date, date, text, numeric, uuid) from public, anon;
grant execute on function waive_class(uuid, text, uuid, date, date, text, numeric, uuid) to authenticated;

-- ───────────────────────── "Previous balance": one, or many at once ─────────────────────────
-- The single entry (022b) and the bulk entry share one writer. Same rules as 022b: one per student (unless the earlier
-- one was waived), amount > 0 with 2 decimals, a note of 3–300 characters, the month before everything else.
create or replace function _has_opening(p_inst uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from fee_obligations o join fee_assignments fa on fa.id = o.assignment_id
                  join fee_types ft on ft.id = fa.fee_type_id and ft.frequency = 'opening_balance'
                 where o.institution_id = p_inst and o.student_id = p_student
                   and not exists (select 1 from fee_waivers w where w.obligation_id = o.id));
$$;
revoke all on function _has_opening(uuid, uuid) from public, anon, authenticated;

create or replace function _opening_balance(p_inst uuid, p_student uuid, p_amount numeric, p_note text, out o_id uuid, out o_period date)
language plpgsql security definer set search_path = public as $$
declare s students%rowtype; v_fee uuid; v_aid uuid;
begin
  perform _check_amount(p_amount);
  -- Lock order: the institution, then the student. NO KEY UPDATE serialises previous-balance writers (one system
  -- category, one per student) without blocking payments, whose inserts only need KEY SHARE on the institution.
  perform 1 from institutions where id = p_inst for no key update;
  select * into s from students where id = p_student and institution_id = p_inst for update;
  if not found then raise exception 'not_found'; end if;
  select id into v_fee from fee_types where institution_id = p_inst and frequency = 'opening_balance';
  if v_fee is null then
    if exists (select 1 from fee_types where institution_id = p_inst and lower(name) = lower('Previous balance')) then
      raise exception 'system_fee_name_taken';
    end if;
    perform set_config('kosh.system_fee', 'on', true);
    insert into fee_types (institution_id, name, name_bn, frequency, default_amount, is_active)
    values (p_inst, 'Previous balance', 'আগের বকেয়া', 'opening_balance', 1, false) returning id into v_fee;
    perform set_config('kosh.system_fee', 'off', true);
  end if;
  if _has_opening(p_inst, p_student) then raise exception 'opening_exists'; end if;
  select (least(date_trunc('month', s.admitted_on)::date, _this_month(),
                coalesce((select min(o.period) from fee_obligations o where o.student_id = p_student), _this_month()))
          - interval '1 month')::date into o_period;
  insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month, end_month)
  values (p_inst, p_student, v_fee, p_amount, o_period, o_period) returning id into v_aid;
  insert into fee_obligations (institution_id, assignment_id, student_id, period, amount_due)
  values (p_inst, v_aid, p_student, o_period, p_amount) returning id into o_id;
end $$;
revoke all on function _opening_balance(uuid, uuid, numeric, text) from public, anon, authenticated;

create or replace function add_opening_balance(p_student uuid, p_amount numeric, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v_note text := _text(p_note, 3, 300, 'note'); r record; v_name text;
begin
  r := _opening_balance(v_inst, p_student, p_amount, v_note);
  select full_name into v_name from students where id = p_student;
  perform _audit(v_inst, 'opening_balance_add', p_student, jsonb_build_object('name', v_name, 'amount', p_amount::numeric(12,2),
    'note', v_note, 'month', r.o_period));
  return r.o_id;
end $$;

-- Students of a class for the table entry (any status, ≤ 500), with whether they already have a previous balance.
-- Institution Admin only (it feeds a write); scoped to the caller's institution.
create function opening_candidates(p_class uuid, p_section text default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'code', s.student_code, 'name', s.full_name, 'section', s.section,
      'roll', s.roll, 'status', s.status, 'has_opening', _has_opening(s.institution_id, s.id))
      order by s.section nulls last, s.roll nulls last, s.full_name, s.id), '[]')
    from (select * from students where institution_id = _my_inst_or_forbid() and class_id = p_class
            and (nullif(trim(p_section), '') is null or section = trim(p_section))
          order by section nulls last, roll nulls last, full_name, id limit 500) s;
$$;
revoke all on function opening_candidates(uuid, text) from public, anon;
grant execute on function opening_candidates(uuid, text) to authenticated;

-- Check rows [{code, amount, note}] (≤ 500). Every row gets an error code or null; nothing is written.
create or replace function _opening_rows(p_inst uuid, p_rows jsonb)
returns table (line int, code text, student_id uuid, name text, status student_status, amount numeric, note text, error text)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'no_rows'; end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'too_many_rows'; end if;
  return query
  with r as (
    select (e.ord)::int as line, nullif(trim(coalesce(e.v->>'code', '')), '') as code,
           nullif(trim(coalesce(e.v->>'amount', '')), '') as amount_text,
           nullif(regexp_replace(trim(coalesce(e.v->>'note', '')), '\s+', ' ', 'g'), '') as note
      from jsonb_array_elements(p_rows) with ordinality e(v, ord)),
  j as (
    select r.*, s.id as sid, s.full_name, s.status as st,
           case when r.amount_text ~ '^\d{1,8}(\.\d{1,2})?$' then r.amount_text::numeric end as amt,
           count(*) over (partition by lower(r.code)) as dup,
           row_number() over (partition by lower(r.code) order by r.line) as nth
      from r left join students s on s.institution_id = p_inst and lower(s.student_code) = lower(r.code))
  select j.line, j.code, j.sid, j.full_name, j.st, j.amt, j.note,
         case when j.code is null then 'code_required'
              when j.sid is null then 'unknown_student'
              when j.dup > 1 then 'duplicate_row'
              when j.amt is null or j.amt <= 0 or j.amt > 10000000 then 'invalid_amount'
              when j.note is not null and (length(j.note) < 3 or length(j.note) > 300) then 'invalid_note'
              when _has_opening(p_inst, j.sid) then 'opening_exists'
         end
    from j order by j.line;
end $$;
revoke all on function _opening_rows(uuid, jsonb) from public, anon, authenticated;

create function preview_opening_balances(p_rows jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v jsonb;
begin
  with r as (select * from _opening_rows(v_inst, p_rows))
  select jsonb_build_object(
    'rows', jsonb_agg(jsonb_build_object('line', line, 'code', code, 'student_id', student_id, 'name', name, 'status', status,
                 'amount', amount::numeric(12,2)::text, 'note', note, 'error', error) order by line),
    'count', count(*), 'ok', count(*) filter (where error is null), 'errors', count(*) filter (where error is not null),
    'total', coalesce(sum(amount) filter (where error is null), 0)::numeric(14,2)::text)
  into v from r;
  return v;
end $$;
revoke all on function preview_opening_balances(jsonb) from public, anon;
grant execute on function preview_opening_balances(jsonb) to authenticated;

-- All or nothing: any row with an error refuses the whole batch ('rows_invalid'); the total must equal the preview.
create function add_opening_balances(p_rows jsonb, p_note text, p_expected_total numeric, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v_note text := _text(p_note, 3, 300, 'note'); v_done jsonb; r record;
  v_total numeric(14,2); v_n int; v_result jsonb; w record;
begin
  if p_request_id is null then raise exception 'invalid_request'; end if;
  select result into v_done from bulk_requests where id = p_request_id and institution_id = v_inst and kind = 'opening_bulk';
  if found then return v_done; end if;
  perform 1 from institutions where id = v_inst for no key update;   -- one previous-balance writer at a time (see above)
  select result into v_done from bulk_requests where id = p_request_id and institution_id = v_inst and kind = 'opening_bulk';
  if found then return v_done; end if;

  drop table if exists _ob;
  create temp table _ob on commit drop as select * from _opening_rows(v_inst, p_rows);
  if exists (select 1 from _ob where error is not null) then raise exception 'rows_invalid'; end if;
  select sum(amount), count(*) into v_total, v_n from _ob;
  if p_expected_total is null or v_total <> p_expected_total then raise exception 'preview_changed'; end if;

  for r in select * from _ob order by student_id loop        -- students in id order (lock order)
    w := _opening_balance(v_inst, r.student_id, r.amount, coalesce(r.note, v_note));
    -- one row per student too, so the student's own history shows it like a single entry
    perform _audit(v_inst, 'opening_balance_add', r.student_id, jsonb_build_object('name', r.name,
      'amount', r.amount::numeric(12,2), 'note', coalesce(r.note, v_note), 'month', w.o_period, 'bulk', p_request_id));
  end loop;

  v_result := jsonb_build_object('count', v_n, 'total', v_total::text);
  insert into bulk_requests (id, institution_id, kind, result, created_by) values (p_request_id, v_inst, 'opening_bulk', v_result, auth.uid());
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'opening_balance_bulk', 'student', null,
          jsonb_build_object('count', v_n, 'total', v_total, 'note', v_note, 'request', p_request_id));
  drop table _ob;
  return v_result;
end $$;
revoke all on function add_opening_balances(jsonb, text, numeric, uuid) from public, anon;
grant execute on function add_opening_balances(jsonb, text, numeric, uuid) to authenticated;
