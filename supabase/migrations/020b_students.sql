-- 020b: students — profile fields, class history, and every student / fee-assignment write through audited
--       SECURITY DEFINER functions (plan: docs/plans/phase-5-institution.md, PR 5.2).
--
-- Run AFTER 020a, in a separate run (020a adds the enum value 'graduated' used here).
-- Applied migrations are not edited; what changes is replaced here (create or replace).
--
-- Fixes the reactivation back-dues bug (plan §0, problem 1):
--   * status changes only through set_student_status();
--   * leaving 'active' charges the current month (it was due on the 1st) and closes every fee after it;
--   * coming back to 'active' restarts the fees from that month — the months in between never get an obligation.
-- Fixes direct writes (problem 2): students and fee_assignments lose their insert/update policies and grants.
--
-- One rule everywhere ("effective month"): a change that affects fees never touches a month that is already due.
--   * admission: fees start this month or next month (never earlier: no back-dues are created);
--   * class change and a student's own fee change: from NEXT month (this month stays as it was);
--   * reactivation: from THIS month.
-- Obligations, payments and allocations are never updated or deleted (ledger triggers from 004 stay).

-- ───────────────────────── search extension ─────────────────────────
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

-- ───────────────────────── students: new columns ─────────────────────────
alter table students
  add column section text,
  add column roll int,
  add column address text,
  add column updated_at timestamptz not null default now(),
  add constraint students_section_len check (section is null or (length(section) between 1 and 20 and section = trim(section))),
  add constraint students_roll_range check (roll is null or roll between 1 and 99999),
  add constraint students_address_len check (address is null or (length(address) between 1 and 200 and address = trim(address)));
-- Old columns get no new CHECK: a check is re-tested on every update of a row, so an old row that does not match
-- would block even a status change. The functions below validate and normalise every new value instead.

-- Why an assignment stopped (null = open or never stopped by these functions). Used by reactivation.
alter table fee_assignments
  add column ended_reason text,
  add column updated_at timestamptz not null default now(),
  add constraint fee_assignments_ended_reason check (ended_reason is null or ended_reason in ('status', 'class_change', 'fee_change'));

create index students_inst_class_section_roll_idx on students (institution_id, class_id, section, roll);
create index students_inst_name_idx on students (institution_id, full_name);
create index fee_assignments_student_idx on fee_assignments (student_id, fee_type_id, start_month desc);
create index payments_inst_student_paid_idx on payments (institution_id, student_id, paid_at desc);
-- Search by name, student ID or guardian phone (ILIKE '%…%'), whichever schema pg_trgm lives in.
do $$ declare s text;
begin
  select n.nspname into s from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_trgm';
  execute format('create index students_name_trgm_idx on students using gin (full_name %I.gin_trgm_ops)', s);
  execute format('create index students_code_trgm_idx on students using gin (student_code %I.gin_trgm_ops)', s);
  execute format('create index students_phone_trgm_idx on students using gin (guardian_phone %I.gin_trgm_ops)', s);
end $$;

-- ───────────────────────── class history (append-only) ─────────────────────────
create table student_class_history (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id),
  student_id uuid not null,
  from_class_id uuid,
  to_class_id uuid,
  kind text not null check (kind in ('admission', 'change', 'promotion')),
  effective_month date not null check (effective_month = date_trunc('month', effective_month)::date),
  reason text check (reason is null or length(reason) between 3 and 300),
  batch_id uuid,
  changed_by uuid references profiles(id),
  changed_at timestamptz not null default now(),
  foreign key (student_id, institution_id) references students (id, institution_id),
  foreign key (from_class_id, institution_id) references classes (id, institution_id),
  foreign key (to_class_id, institution_id) references classes (id, institution_id)
);
create index student_class_history_student_idx on student_class_history (student_id, changed_at desc);
create index student_class_history_batch_idx on student_class_history (batch_id) where batch_id is not null;
create trigger student_class_history_guard before update or delete on student_class_history
  for each row execute function ledger_guard();
alter table student_class_history enable row level security;
revoke all on student_class_history from public, anon, authenticated;
grant select on student_class_history to authenticated;
create policy sch_sel on student_class_history for select to authenticated using (is_super_admin() or institution_id = my_institution_id());

-- ───────────────────────── no more direct writes ─────────────────────────
drop policy if exists students_ins on students;
drop policy if exists students_upd on students;
drop policy if exists fee_assignments_ins on fee_assignments;
drop policy if exists fee_assignments_upd on fee_assignments;
revoke insert, update on students, fee_assignments from authenticated;

-- ───────────────────────── time + generation ─────────────────────────
-- Today in Asia/Dhaka (rule 8). Tests replace this function to move the clock; nothing else may.
create or replace function _today() returns date language sql stable as $$ select (now() at time zone 'Asia/Dhaka')::date $$;
create or replace function _this_month() returns date language sql stable as $$ select date_trunc('month', _today())::date $$;
revoke all on function _today(), _this_month() from public, anon, authenticated;

-- Same rules as 004's generator, optionally for one student. Only 'active' students of active institutions get
-- obligations; an assignment produces months from start_month to least(end_month, p_month). Idempotent.
create or replace function _generate(p_month date, p_institution uuid, p_student uuid) returns int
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
  where fa.is_active
    and (p_institution is null or fa.institution_id = p_institution)
    and (p_student is null or fa.student_id = p_student)
  on conflict (assignment_id, period) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function _generate(date, uuid, uuid) from public, anon, authenticated;

-- Same signature as 004 (the daily pg_cron job calls it), same behaviour.
create or replace function _generate_obligations(p_month date, p_institution uuid default null) returns int
language sql security definer set search_path = public as $$ select _generate(p_month, p_institution, null) $$;
revoke all on function _generate_obligations(date, uuid) from public, anon, authenticated;

create or replace function generate_my_obligations() returns int
language plpgsql security definer set search_path = public as $$
declare v uuid := my_institution_id();
begin
  if v is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return _generate(_this_month(), v, null);
end $$;

-- ───────────────────────── validation helpers ─────────────────────────
create or replace function _text(p text, p_min int, p_max int, p_err text) returns text language plpgsql immutable as $$
declare v text := nullif(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g'), '');
begin
  if v is null then
    if p_min > 0 then raise exception '%', p_err || '_required'; end if;
    return null;
  end if;
  if length(v) < p_min or length(v) > p_max then raise exception '%', 'invalid_' || p_err; end if;
  return v;
end $$;

-- Bangladesh mobile: 01XXXXXXXXX (spaces, dashes and a leading +88 / 88 are removed).
create or replace function _phone(p text) returns text language plpgsql immutable as $$
declare v text := regexp_replace(coalesce(p, ''), '[\s\-()]', '', 'g');
begin
  if v = '' then return null; end if;
  v := regexp_replace(v, '^\+?88', '');
  if v !~ '^01[3-9][0-9]{8}$' then raise exception 'invalid_phone'; end if;
  return v;
end $$;
revoke all on function _text(text, int, int, text), _phone(text) from public, anon, authenticated;

-- [{"fee_type_id": uuid, "amount": "1200.00"}, ...] → checked arrays (active categories of this institution).
create or replace function _fee_list(p_inst uuid, p_fees jsonb, out ids uuid[], out amts numeric[])
language plpgsql stable security definer set search_path = public as $$
begin
  if p_fees is null or jsonb_typeof(p_fees) <> 'array' or jsonb_array_length(p_fees) > 50 then raise exception 'invalid_fees'; end if;
  select coalesce(array_agg((e->>'fee_type_id')::uuid), '{}'), coalesce(array_agg(_check_amount((e->>'amount')::numeric)), '{}')
    into ids, amts from jsonb_array_elements(p_fees) e;
  if cardinality(ids) <> (select count(distinct x) from unnest(ids) x) then raise exception 'duplicate_fee_type'; end if;
  if exists (select 1 from unnest(ids) x where x is null or not exists
      (select 1 from fee_types f where f.id = x and f.institution_id = p_inst and f.is_active)) then raise exception 'invalid_fee_type'; end if;
end $$;
revoke all on function _fee_list(uuid, jsonb) from public, anon, authenticated;

create or replace function _open_class(p_inst uuid, p_class uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_class is not null and not exists (select 1 from classes where id = p_class and institution_id = p_inst and archived_at is null) then
    raise exception 'invalid_class';
  end if;
end $$;
revoke all on function _open_class(uuid, uuid) from public, anon, authenticated;

-- Start (or re-open) an assignment at p_start. A row at the same start month cannot have an obligation yet
-- (p_start is never earlier than the current month and is only reused when nothing was generated), so updating it is safe.
create or replace function _start_fee(p_inst uuid, p_student uuid, p_fee uuid, p_amount numeric, p_start date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from fee_assignments fa join fee_obligations o on o.assignment_id = fa.id
              where fa.student_id = p_student and fa.fee_type_id = p_fee and fa.start_month = p_start) then
    raise exception 'already_charged';
  end if;
  insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month)
  values (p_inst, p_student, p_fee, p_amount, p_start)
  on conflict (student_id, fee_type_id, start_month) do update
    set amount = excluded.amount, is_active = true, end_month = null, ended_reason = null, updated_at = now();
end $$;
revoke all on function _start_fee(uuid, uuid, uuid, numeric, date) from public, anon, authenticated;

-- Stop the student's open MONTHLY assignments (one category, or all when p_fee is null) after p_last:
-- one that already started ends at p_last; one that starts later is switched off. Obligations are not touched.
create or replace function _stop_monthly(p_student uuid, p_fee uuid, p_last date, p_reason text) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  update fee_assignments fa set
    end_month = case when fa.start_month <= p_last then p_last else fa.end_month end,
    is_active = case when fa.start_month <= p_last then fa.is_active else false end,
    ended_reason = p_reason, updated_at = now()
  from fee_types ft
  where ft.id = fa.fee_type_id and ft.frequency = 'monthly'
    and fa.student_id = p_student and (p_fee is null or fa.fee_type_id = p_fee)
    and fa.is_active and (fa.end_month is null or fa.end_month > p_last);
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function _stop_monthly(uuid, uuid, date, text) from public, anon, authenticated;

create or replace function _audit(p_inst uuid, p_action text, p_id uuid, p_details jsonb) returns void
language sql security definer set search_path = public as $$
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), p_inst, p_action, 'student', p_id::text, jsonb_strip_nulls(p_details));
$$;
revoke all on function _audit(uuid, text, uuid, jsonb) from public, anon, authenticated;

-- ───────────────────────── admission ─────────────────────────
-- p_fees null = the class's default fees (Settings → Classes); otherwise exactly this list (the admin may edit it).
-- Fees start this month, or next month when p_fees_next. The month is decided here (Asia/Dhaka), never sent by the
-- client, so admission can never create back-dues.
-- p_admitted_on is only information (any past date, e.g. for students who joined before Kosh).
create or replace function create_student(
  p_code text, p_name text, p_class uuid, p_section text default null, p_roll int default null,
  p_guardian_name text default null, p_guardian_phone text default null, p_address text default null,
  p_admitted_on date default null, p_fees_next boolean default false, p_fees jsonb default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := _my_inst_or_forbid(); v_id uuid; v_month date := _this_month();
  v_code text := _text(p_code, 1, 30, 'student_code'); v_name text := _text(p_name, 2, 100, 'name');
  v_from date := case when coalesce(p_fees_next, false) then (v_month + interval '1 month')::date else v_month end;
  v_on date := coalesce(p_admitted_on, _today());
  v_ids uuid[]; v_amts numeric[]; v_fees jsonb;
begin
  perform _open_class(v_inst, p_class);
  if p_roll is not null and p_roll not between 1 and 99999 then raise exception 'invalid_roll'; end if;
  if v_on > _today() or v_on < date '1990-01-01' then raise exception 'invalid_admitted_on'; end if;
  perform pg_advisory_xact_lock(hashtext('student_code:' || v_inst::text || lower(v_code)));
  if exists (select 1 from students where institution_id = v_inst and lower(student_code) = lower(v_code)) then
    raise exception 'duplicate_student_code';
  end if;
  if p_fees is null then
    select coalesce(array_agg(cf.fee_type_id), '{}'), coalesce(array_agg(cf.amount), '{}') into v_ids, v_amts
      from class_fees cf join fee_types f on f.id = cf.fee_type_id and f.is_active where cf.class_id = p_class;
  else
    select ids, amts into v_ids, v_amts from _fee_list(v_inst, p_fees);
  end if;

  insert into students (institution_id, student_code, full_name, class_id, section, roll, guardian_name, guardian_phone, address, admitted_on)
  values (v_inst, v_code, v_name, p_class, _text(p_section, 0, 20, 'section'), p_roll, _text(p_guardian_name, 0, 100, 'guardian_name'),
          _phone(p_guardian_phone), _text(p_address, 0, 200, 'address'), v_on)
  returning id into v_id;
  insert into student_class_history (institution_id, student_id, to_class_id, kind, effective_month, changed_by)
  values (v_inst, v_id, p_class, 'admission', v_from, auth.uid());
  insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month)
  select v_inst, v_id, x.id, x.amount, v_from from unnest(v_ids, v_amts) as x(id, amount);
  if v_from <= v_month then perform _generate(v_month, v_inst, v_id); end if;

  select coalesce(jsonb_object_agg(f.name, x.amount order by f.name), '{}') into v_fees
    from unnest(v_ids, v_amts) as x(id, amount) join fee_types f on f.id = x.id;
  perform _audit(v_inst, 'student_create', v_id, jsonb_build_object('name', v_name, 'student_code', v_code,
    'class', (select name from classes where id = p_class), 'fees_from', v_from, 'fees', v_fees));
  return v_id;
end $$;

-- Profile fields only. Class, status and fees have their own functions (they move money).
create or replace function update_student(
  p_id uuid, p_code text, p_name text, p_section text, p_roll int, p_guardian_name text, p_guardian_phone text,
  p_address text, p_admitted_on date
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := _my_inst_or_forbid(); s students%rowtype; v_changes jsonb := '{}';
  v_code text := _text(p_code, 1, 30, 'student_code'); v_name text := _text(p_name, 2, 100, 'name');
  v_section text := _text(p_section, 0, 20, 'section'); v_gname text := _text(p_guardian_name, 0, 100, 'guardian_name');
  v_phone text := _phone(p_guardian_phone); v_address text := _text(p_address, 0, 200, 'address');
begin
  if p_roll is not null and p_roll not between 1 and 99999 then raise exception 'invalid_roll'; end if;
  if p_admitted_on is null or p_admitted_on > _today() or p_admitted_on < date '1990-01-01' then raise exception 'invalid_admitted_on'; end if;
  select * into s from students where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  if lower(v_code) <> lower(s.student_code) then
    perform pg_advisory_xact_lock(hashtext('student_code:' || v_inst::text || lower(v_code)));
    if exists (select 1 from students where institution_id = v_inst and id <> p_id and lower(student_code) = lower(v_code)) then
      raise exception 'duplicate_student_code';
    end if;
  end if;
  if s.student_code is distinct from v_code then v_changes := v_changes || jsonb_build_object('student_code', jsonb_build_array(s.student_code, v_code)); end if;
  if s.full_name is distinct from v_name then v_changes := v_changes || jsonb_build_object('full_name', jsonb_build_array(s.full_name, v_name)); end if;
  if s.section is distinct from v_section then v_changes := v_changes || jsonb_build_object('section', jsonb_build_array(s.section, v_section)); end if;
  if s.roll is distinct from p_roll then v_changes := v_changes || jsonb_build_object('roll', jsonb_build_array(s.roll, p_roll)); end if;
  if s.guardian_name is distinct from v_gname then v_changes := v_changes || jsonb_build_object('guardian_name', jsonb_build_array(s.guardian_name, v_gname)); end if;
  if s.guardian_phone is distinct from v_phone then v_changes := v_changes || jsonb_build_object('guardian_phone', jsonb_build_array(s.guardian_phone, v_phone)); end if;
  if s.address is distinct from v_address then v_changes := v_changes || jsonb_build_object('address', jsonb_build_array(s.address, v_address)); end if;
  if s.admitted_on is distinct from p_admitted_on then v_changes := v_changes || jsonb_build_object('admitted_on', jsonb_build_array(s.admitted_on, p_admitted_on)); end if;
  if v_changes = '{}' then return; end if;
  update students set student_code = v_code, full_name = v_name, section = v_section, roll = p_roll, guardian_name = v_gname,
    guardian_phone = v_phone, address = v_address, admitted_on = p_admitted_on, updated_at = now()
  where id = p_id;
  perform _audit(v_inst, 'student_update', p_id, jsonb_build_object('name', v_name, 'changes', v_changes));
end $$;

-- ───────────────────────── status (the back-dues fix) ─────────────────────────
-- active → inactive / graduated: this month is charged (due since the 1st), every monthly fee stops after it,
--   one-time fees of later months are switched off. Reason required.
-- inactive / graduated → active: fees restart THIS month: the latest stopped monthly fee of each category starts again
--   with the same amount; one-time fees of this month or later come back. Months in between get nothing.
-- inactive ↔ graduated: label only (fees are already stopped). Reason required.
create or replace function set_student_status(p_id uuid, p_status student_status, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := _my_inst_or_forbid(); s students%rowtype; v_month date := _this_month();
  v_reason text := _text(p_reason, 0, 300, 'reason'); r record;
begin
  if p_status is null then raise exception 'invalid_status'; end if;
  select * into s from students where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  if s.status = p_status then return; end if;
  if p_status <> 'active' and (v_reason is null or length(v_reason) < 3) then raise exception 'reason_required'; end if;

  if s.status = 'active' then
    perform _generate(v_month, v_inst, p_id);                       -- while still active: this month is due
    perform _stop_monthly(p_id, null, v_month, 'status');
    update fee_assignments fa set is_active = false, ended_reason = 'status', updated_at = now()
      from fee_types ft
     where ft.id = fa.fee_type_id and ft.frequency = 'one_time' and fa.student_id = p_id and fa.is_active
       and fa.start_month > v_month;
  elsif p_status = 'active' then
    -- Rows stopped before 020 (direct status updates) are still open: close them at their last generated month.
    update fee_assignments fa set
      end_month = (select max(o.period) from fee_obligations o where o.assignment_id = fa.id),
      is_active = exists (select 1 from fee_obligations o where o.assignment_id = fa.id),
      ended_reason = 'status', updated_at = now()
    from fee_types ft
    where ft.id = fa.fee_type_id and ft.frequency = 'monthly' and fa.student_id = p_id and fa.is_active
      and fa.end_month is null and fa.start_month < v_month;
    -- Restart the latest stopped monthly fee of each category.
    for r in
      select distinct on (fa.fee_type_id) fa.*
        from fee_assignments fa join fee_types ft on ft.id = fa.fee_type_id and ft.frequency = 'monthly'
       where fa.student_id = p_id
       order by fa.fee_type_id, fa.start_month desc
    loop
      continue when r.ended_reason is distinct from 'status';
      if r.is_active and r.end_month >= v_month then
        -- stopped this very month and this month is already charged on it: simply re-open it (no double charge)
        update fee_assignments set end_month = null, ended_reason = null, updated_at = now() where id = r.id;
      elsif not r.is_active and r.start_month >= v_month then
        update fee_assignments set is_active = true, end_month = null, ended_reason = null, updated_at = now() where id = r.id;
      else
        perform _start_fee(v_inst, p_id, r.fee_type_id, r.amount, v_month);
      end if;
    end loop;
    update fee_assignments fa set is_active = true, ended_reason = null, updated_at = now()
      from fee_types ft
     where ft.id = fa.fee_type_id and ft.frequency = 'one_time' and fa.student_id = p_id and not fa.is_active
       and fa.ended_reason = 'status' and fa.start_month >= v_month;
  end if;

  update students set status = p_status, status_reason = v_reason, updated_at = now() where id = p_id;
  if p_status = 'active' then perform _generate(v_month, v_inst, p_id); end if;
  perform _audit(v_inst, case p_status when 'active' then 'student_reactivate' when 'graduated' then 'student_graduate' else 'student_deactivate' end,
    p_id, jsonb_build_object('name', s.full_name, 'from', s.status, 'to', p_status, 'reason', v_reason, 'month', v_month));
end $$;

-- ───────────────────────── class change ─────────────────────────
-- From NEXT month: monthly fees of the old class stop after this month; the new class's default monthly fees start.
-- One-time fees are not added (an admission fee must not be charged again); add one from the student's fees if needed.
-- Only for active students (an inactive student's fees are stopped; change the class after reactivating).
create or replace function change_student_class(p_id uuid, p_class uuid, p_reason text default null)
returns date language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := _my_inst_or_forbid(); s students%rowtype; v_month date := _this_month();
  v_eff date := (_this_month() + interval '1 month')::date; v_reason text := _text(p_reason, 0, 300, 'reason');
  v_fees jsonb; r record;
begin
  if p_class is null then raise exception 'invalid_class'; end if;
  perform _open_class(v_inst, p_class);
  select * into s from students where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  if s.status <> 'active' then raise exception 'student_not_active'; end if;
  if s.class_id is not distinct from p_class then raise exception 'same_class'; end if;
  if v_reason is not null and length(v_reason) < 3 then raise exception 'invalid_reason'; end if;

  perform _generate(v_month, v_inst, p_id);
  perform _stop_monthly(p_id, null, v_month, 'class_change');
  for r in select cf.fee_type_id, cf.amount from class_fees cf join fee_types f on f.id = cf.fee_type_id and f.is_active and f.frequency = 'monthly'
            where cf.class_id = p_class loop
    perform _start_fee(v_inst, p_id, r.fee_type_id, r.amount, v_eff);
  end loop;
  update students set class_id = p_class, updated_at = now() where id = p_id;
  insert into student_class_history (institution_id, student_id, from_class_id, to_class_id, kind, effective_month, reason, changed_by)
  values (v_inst, p_id, s.class_id, p_class, 'change', v_eff, v_reason, auth.uid());

  select coalesce(jsonb_object_agg(f.name, cf.amount order by f.name), '{}') into v_fees
    from class_fees cf join fee_types f on f.id = cf.fee_type_id and f.is_active and f.frequency = 'monthly' where cf.class_id = p_class;
  perform _audit(v_inst, 'student_class_change', p_id, jsonb_build_object('name', s.full_name,
    'from', (select name from classes where id = s.class_id), 'to', (select name from classes where id = p_class),
    'month', v_eff, 'fees', v_fees, 'reason', v_reason));
  return v_eff;
end $$;

-- ───────────────────────── a student's own fee ─────────────────────────
-- Monthly: the new amount (p_amount) or a stop (p_amount null) applies from NEXT month; this month stays as charged.
-- One-time: for month p_month (this month or later); p_amount null cancels it if it has not been charged yet.
create or replace function set_student_fee(p_id uuid, p_fee_type uuid, p_amount numeric, p_month date default null)
returns date language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := _my_inst_or_forbid(); s students%rowtype; f fee_types%rowtype; v_month date := _this_month();
  v_eff date; v_before numeric; v_a fee_assignments%rowtype;
begin
  select * into s from students where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  if s.status <> 'active' then raise exception 'student_not_active'; end if;
  select * into f from fee_types where id = p_fee_type and institution_id = v_inst;
  if not found then raise exception 'invalid_fee_type'; end if;
  if p_amount is not null then
    perform _check_amount(p_amount);
    if not f.is_active then raise exception 'invalid_fee_type'; end if;
  end if;

  if f.frequency = 'monthly' then
    v_eff := (v_month + interval '1 month')::date;
    -- what applies from next month today; nothing to do if that is already the requested amount (or already stopped)
    select amount into v_before from fee_assignments
     where student_id = p_id and fee_type_id = p_fee_type and is_active and start_month <= v_eff and (end_month is null or end_month >= v_eff)
     order by start_month desc limit 1;
    if p_amount is null and v_before is null then raise exception 'not_found'; end if;
    if v_before = p_amount then return v_eff; end if;
    perform _generate(v_month, v_inst, p_id);
    perform _stop_monthly(p_id, p_fee_type, v_month, 'fee_change');
    if p_amount is not null then perform _start_fee(v_inst, p_id, p_fee_type, p_amount, v_eff); end if;
  else
    if p_month is null or p_month <> date_trunc('month', p_month)::date or p_month < v_month then raise exception 'invalid_month'; end if;
    v_eff := p_month;
    select * into v_a from fee_assignments where student_id = p_id and fee_type_id = p_fee_type and start_month = p_month;
    v_before := case when v_a.is_active then v_a.amount end;
    if p_amount is null then
      if v_a.id is null or not v_a.is_active then raise exception 'not_found'; end if;
      if exists (select 1 from fee_obligations where assignment_id = v_a.id) then raise exception 'already_charged'; end if;
      update fee_assignments set is_active = false, ended_reason = 'fee_change', updated_at = now() where id = v_a.id;
    else
      if v_before = p_amount then return v_eff; end if;
      perform _start_fee(v_inst, p_id, p_fee_type, p_amount, p_month);
      if p_month = v_month then perform _generate(v_month, v_inst, p_id); end if;
    end if;
  end if;
  perform _audit(v_inst, 'student_fee_set', p_id, jsonb_build_object('name', s.full_name, 'fee', f.name,
    'before', v_before, 'after', p_amount, 'month', v_eff));
  return v_eff;
end $$;

-- ───────────────────────── reads (security invoker: RLS decides) ─────────────────────────
-- One page of the students list with its total and each row's outstanding dues, in one query.
-- Search: name, student ID, or guardian phone (digits). Sort: class order, section, roll, name.
-- The WHERE clause holds only the filters given, so every call is planned with its own values (an index per filter,
-- the trigram indexes for search). User text is never part of the SQL: it is passed as a parameter (EXECUTE … USING).
-- _student_list_sql is separate so the load test can EXPLAIN the exact query.
create or replace function _student_list_sql(p_class uuid, p_section text, p_status student_status, p_q text, p_inst uuid) returns text
language sql immutable set search_path = public as $$
  select 'with f as (
    select s.*, c.sort_order as c_order, c.name as c_name, count(*) over () as total
      from students s left join classes c on c.id = s.class_id
     where true'
    || case when p_inst is not null then ' and s.institution_id = $1' else '' end
    || case when p_class is not null then ' and s.class_id = $2' else '' end
    || case when p_section is not null then ' and s.section = $3' else '' end
    || case when p_status is not null then ' and s.status = $4' else '' end
    || case when nullif(trim(coalesce(p_q, '')), '') is not null then
         ' and (s.full_name ilike $5 or s.student_code ilike $5'
         || case when length(regexp_replace(p_q, '\D', '', 'g')) >= 4 then ' or s.guardian_phone like $6' else '' end || ')'
       else '' end
    || '
     order by c.sort_order nulls last, c.name, s.section nulls last, s.roll nulls last, s.full_name, s.id
     limit $7 offset $8)
  select f.id, f.student_code, f.full_name, f.class_id, f.section, f.roll, f.guardian_name, f.guardian_phone, f.status,
         (d.due - pd.paid)::numeric(14,2), f.total
    from f
    left join lateral (select coalesce(sum(o.amount_due), 0) as due from fee_obligations o
                        where o.institution_id = f.institution_id and o.student_id = f.id) d on true
    left join lateral (select coalesce(sum(a.amount), 0) as paid from fee_obligations o
                         join payment_allocations a on a.obligation_id = o.id
                         join payments p on p.id = a.payment_id and p.status = ''confirmed''
                        where o.institution_id = f.institution_id and o.student_id = f.id) pd on true
   order by f.c_order nulls last, f.c_name, f.section nulls last, f.roll nulls last, f.full_name, f.id';
$$;

create or replace function student_list(
  p_class uuid default null, p_section text default null, p_status student_status default null, p_q text default null,
  p_limit int default 50, p_offset int default 0, p_inst uuid default null
) returns table (id uuid, student_code text, full_name text, class_id uuid, section text, roll int, guardian_name text,
                 guardian_phone text, status student_status, outstanding numeric, total bigint)
language plpgsql stable security invoker set search_path = public as $$
declare
  v_q text := nullif(trim(coalesce(p_q, '')), '');
  -- LIKE wildcards typed by the user are matched literally.
  v_like text := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_phone text := '%' || regexp_replace(coalesce(p_q, ''), '\D', '', 'g') || '%';
begin
  return query execute _student_list_sql(p_class, nullif(trim(p_section), ''), p_status, v_q, p_inst)
    using p_inst, p_class, nullif(trim(p_section), ''), p_status, v_like, v_phone,
          least(greatest(coalesce(p_limit, 50), 1), 100), greatest(coalesce(p_offset, 0), 0);
end $$;

-- Status counts (tabs) and the sections in use (filter), in one query.
create or replace function student_filters(p_inst uuid default null) returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from students
                         where p_inst is null or institution_id = p_inst group by status) x), '{}'),
    'sections', coalesce((select jsonb_agg(section order by section) from (select distinct section from students
                         where (p_inst is null or institution_id = p_inst) and section is not null limit 100) y), '[]'));
$$;

-- Everything the profile page shows except payments (paginated separately), in one query.
create or replace function student_profile(p_id uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'student', to_jsonb(s) || jsonb_build_object('class_name', c.name, 'class_name_bn', c.name_bn, 'class_archived', c.archived_at is not null),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('id', fa.id, 'fee_type_id', fa.fee_type_id, 'name', ft.name, 'frequency', ft.frequency,
        'amount', fa.amount, 'start_month', fa.start_month, 'end_month', fa.end_month, 'is_active', fa.is_active, 'ended_reason', fa.ended_reason)
        order by (fa.is_active and (fa.end_month is null or fa.end_month >= _this_month())) desc, ft.name, fa.start_month desc)
      from fee_assignments fa join fee_types ft on ft.id = fa.fee_type_id where fa.student_id = s.id), '[]'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', h.kind, 'from', fc.name, 'from_bn', fc.name_bn, 'to', tc.name, 'to_bn', tc.name_bn,
        'month', h.effective_month, 'reason', h.reason, 'at', h.changed_at) order by h.changed_at desc)
      from (select * from student_class_history where student_id = s.id order by changed_at desc limit 50) h
      left join classes fc on fc.id = h.from_class_id left join classes tc on tc.id = h.to_class_id), '[]'),
    'dues', coalesce((select jsonb_agg(jsonb_build_object('period', b.period, 'name', b.name, 'due', b.amount_due, 'paid', b.paid,
        'outstanding', b.amount_due - b.paid) order by b.period desc, b.name)
      from (select o.period, ft.name, o.amount_due,
                   (select coalesce(sum(a.amount), 0) from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
                     where a.obligation_id = o.id) as paid
              from fee_obligations o join fee_assignments fa on fa.id = o.assignment_id join fee_types ft on ft.id = fa.fee_type_id
             where o.institution_id = s.institution_id and o.student_id = s.id
             order by o.period desc limit 240) b), '[]'),
    'totals', (select jsonb_build_object('due', coalesce(sum(o.amount_due), 0),
        'paid', coalesce(sum((select coalesce(sum(a.amount), 0) from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
                               where a.obligation_id = o.id)), 0))
      from fee_obligations o where o.institution_id = s.institution_id and o.student_id = s.id),
    'this_month', _this_month()
  )
  from students s left join classes c on c.id = s.class_id
  where s.id = p_id;
$$;
grant execute on function _this_month() to authenticated;   -- read by student_profile (security invoker)
grant execute on function _today() to authenticated;

do $$ declare f text; begin
  foreach f in array array[
    'create_student(text, text, uuid, text, int, text, text, text, date, boolean, jsonb)',
    'update_student(uuid, text, text, text, int, text, text, text, date)',
    'set_student_status(uuid, student_status, text)', 'change_student_class(uuid, uuid, text)',
    'set_student_fee(uuid, uuid, numeric, date)',
    'student_list(uuid, text, student_status, text, int, int, uuid)', '_student_list_sql(uuid, text, student_status, text, uuid)', 'student_filters(uuid)', 'student_profile(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
