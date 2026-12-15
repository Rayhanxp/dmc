-- 022b: admission date + dues from the admission month, "Previous balance", waivers, and every due total in SQL
--      (plan: docs/plans/phase-5-institution.md §10, PR 5.2c).
--
-- Run AFTER 022a, in a separate run (022a adds the enum value 'opening_balance' used here). Applied migrations are not
-- edited: functions whose signature changes are dropped and re-created, the rest are replaced (create or replace).
--
-- Rules (developer decisions, PR #18):
--   * students.admitted_on (exists since 003) is the admission date: not in the future, not older than 5 years
--     (checked when it is set or changed). Fees start in the admission month by default and never before it.
--   * A start month in the past creates every month from it to the current month at once ("backfill"), only after a
--     preview the admin confirms: the confirm call carries the previewed total and is refused if anything changed.
--   * The nightly job (_generate_obligations) still creates every missing month up to the current one and is idempotent;
--     a new guard makes a second obligation for the same student + fee category + month impossible.
--   * "Previous balance" (opening balance) = one obligation of the system category 'opening_balance', only for students
--     whose month-by-month history is unknown. Append-only; wrong ones are waived, never edited or deleted.
--   * Waiver = a new append-only row (fee_waivers) for what is still unpaid on one obligation, with a written reason of at
--     least 10 characters, audited. Outstanding = due − paid − waived everywhere (v_obligation_balances), so payments
--     never go to a waived month.
--   * Past obligations never change when the fee or the class changes (unchanged from 020b).

-- ───────────────────────── fee_types: the system "Previous balance" category ─────────────────────────
-- At most one per institution; created by add_opening_balance only, kept inactive (so no picker, class default or
-- "charge a class" can use it) and never editable.
create unique index fee_types_inst_opening_idx on fee_types (institution_id) where frequency = 'opening_balance';

create or replace function _fee_types_system_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and (old.frequency = 'opening_balance' or new.frequency = 'opening_balance') then
    raise exception 'system_fee_type';
  end if;
  if tg_op = 'INSERT' and new.frequency = 'opening_balance' and coalesce(current_setting('kosh.system_fee', true), '') <> 'on' then
    raise exception 'invalid_frequency';
  end if;
  return new;
end $$;
create trigger fee_types_system_guard before insert or update on fee_types for each row execute function _fee_types_system_guard();

-- ───────────────────────── waivers (append-only ledger) ─────────────────────────
create table fee_waivers (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id),
  obligation_id uuid not null,
  student_id uuid not null,
  amount numeric(12,2) not null check (amount > 0),
  reason text not null check (length(reason) between 10 and 300 and reason = trim(reason)),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  foreign key (obligation_id, institution_id) references fee_obligations (id, institution_id),
  foreign key (student_id, institution_id) references students (id, institution_id)
);
create index fee_waivers_obligation_idx on fee_waivers (obligation_id);
create index fee_waivers_student_idx on fee_waivers (institution_id, student_id);
create trigger fee_waivers_guard before update or delete on fee_waivers for each row execute function ledger_guard();
alter table fee_waivers enable row level security;
revoke all on fee_waivers from public, anon, authenticated;
grant select on fee_waivers to authenticated;
create policy fee_waivers_sel on fee_waivers for select to authenticated
  using ((select is_super_admin()) or institution_id = (select my_institution_id()));

-- Outstanding = due − confirmed payments − waivers. Same columns as 004 (record_payment, reports and v_student_dues
-- read it), plus amount_waived at the end.
create or replace view v_obligation_balances with (security_invoker = true) as
select o.id as obligation_id, o.institution_id, o.student_id, o.assignment_id, o.period, o.amount_due,
       coalesce(sum(a.amount) filter (where p.status = 'confirmed'), 0)::numeric(12,2) as amount_paid,
       (o.amount_due - coalesce(sum(a.amount) filter (where p.status = 'confirmed'), 0) - w.amt)::numeric(12,2) as amount_outstanding,
       w.amt::numeric(12,2) as amount_waived
from fee_obligations o
cross join lateral (select coalesce(sum(fw.amount), 0) as amt from fee_waivers fw where fw.obligation_id = o.id) w
left join payment_allocations a on a.obligation_id = o.id
left join payments p on p.id = a.payment_id
group by o.id, w.amt;

-- ───────────────────────── never two obligations for one student + category + month ─────────────────────────
-- (assignment, period) was already unique (004). This also covers two assignments of the same category, e.g. a backfill
-- next to the current fee plan. A plain check (no lock): every writer that can create such a pair locks the student row.
create or replace function _obligation_unique_guard() returns trigger language plpgsql as $$
declare v_fee uuid;
begin
  select fee_type_id into v_fee from fee_assignments where id = new.assignment_id;
  if exists (select 1 from fee_obligations o join fee_assignments fa on fa.id = o.assignment_id
              where o.student_id = new.student_id and o.period = new.period and fa.fee_type_id = v_fee and o.assignment_id <> new.assignment_id) then
    raise exception 'duplicate_obligation';
  end if;
  return new;
end $$;
create trigger fee_obligations_unique_guard before insert on fee_obligations for each row execute function _obligation_unique_guard();

-- Same as 020b, and it skips a month that the same category already charged through another assignment (the guard above
-- would refuse it), so the nightly job can never stop on it.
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
    and not exists (select 1 from fee_obligations o2 join fee_assignments fa2 on fa2.id = o2.assignment_id
                     where o2.student_id = fa.student_id and o2.period = m.period and fa2.fee_type_id = fa.fee_type_id
                       and fa2.id <> fa.id)
  on conflict (assignment_id, period) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function _generate(date, uuid, uuid) from public, anon, authenticated;

-- ───────────────────────── admission date ─────────────────────────
create or replace function _check_admitted_on(p date) returns date language plpgsql stable as $$
begin
  if p is null or p > _today() or p < (_today() - interval '5 years')::date then raise exception 'invalid_admitted_on'; end if;
  return p;
end $$;
revoke all on function _check_admitted_on(date) from public, anon, authenticated;

-- What admission creates now: one row per (category, month) up to the current month. Class defaults when p_fees is null.
create or replace function _admission_plan(p_inst uuid, p_class uuid, p_fees jsonb, p_from date)
returns table (fee_type_id uuid, name text, name_bn text, frequency fee_frequency, amount numeric, period date)
language plpgsql stable security definer set search_path = public as $$
declare v_ids uuid[]; v_amts numeric[];
begin
  if p_fees is null then
    select coalesce(array_agg(cf.fee_type_id), '{}'), coalesce(array_agg(cf.amount), '{}') into v_ids, v_amts
      from class_fees cf join fee_types f on f.id = cf.fee_type_id and f.is_active where cf.class_id = p_class;
  else
    select ids, amts into v_ids, v_amts from _fee_list(p_inst, p_fees);
  end if;
  return query
    select f.id, f.name, f.name_bn, f.frequency, x.amount, m.period
      from unnest(v_ids, v_amts) as x(id, amount)
      join fee_types f on f.id = x.id
      cross join lateral (
        select gs::date as period from generate_series(p_from, _this_month(), interval '1 month') gs where f.frequency = 'monthly'
        union all
        select p_from where f.frequency = 'one_time' and p_from <= _this_month()) m;
end $$;
revoke all on function _admission_plan(uuid, uuid, jsonb, date) from public, anon, authenticated;

create or replace function _fees_from(p_admitted_on date, p_fees_from date, p_fees_next boolean) returns date
language plpgsql stable as $$
declare v_adm date := date_trunc('month', p_admitted_on)::date; v_from date;
begin
  v_from := coalesce(p_fees_from, case when coalesce(p_fees_next, false) then (_this_month() + interval '1 month')::date else v_adm end);
  if v_from <> date_trunc('month', v_from)::date or v_from > (_this_month() + interval '1 month')::date then raise exception 'invalid_month'; end if;
  if v_from < v_adm then raise exception 'before_admission'; end if;
  return v_from;
end $$;
revoke all on function _fees_from(date, date, boolean) from public, anon, authenticated;

-- Read-only preview for the Add student dialog: which months admission will create now (fees from a past month).
create function preview_admission(p_class uuid, p_admitted_on date, p_fees_from date default null, p_fees jsonb default null,
  p_fees_next boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v_on date := _check_admitted_on(coalesce(p_admitted_on, _today()));
  v_from date := _fees_from(v_on, p_fees_from, p_fees_next); v_out jsonb;
begin
  perform _open_class(v_inst, p_class);
  with p as (select * from _admission_plan(v_inst, p_class, p_fees, v_from)),
  m as (select period, sum(amount) as amount,
               jsonb_agg(jsonb_build_object('name', name, 'name_bn', name_bn, 'amount', amount::numeric(12,2)::text) order by name) as items
          from p group by period)
  select jsonb_build_object(
    'admitted_on', v_on, 'fees_from', v_from, 'this_month', _this_month(),
    'months', coalesce((select jsonb_agg(jsonb_build_object('period', period, 'amount', amount::numeric(12,2)::text, 'items', items) order by period) from m), '[]'),
    'count', (select count(*) from m),
    'past', (select count(*) from m where period < _this_month()),
    'per_month', (select case when count(distinct amount) = 1 then min(amount)::numeric(12,2)::text end from m),
    'total', (select coalesce(sum(amount), 0)::numeric(14,2)::text from p))
  into v_out;
  return v_out;
end $$;

-- Admission (replaced; 020b's parameters unchanged, two new ones at the end so older callers still work):
--   p_fees_from: first fee month (default = admission month; never before it; at most next month).
--   p_backfill_total: when fees start in a past month, the total the admin confirmed in preview_admission. Refused
--   (backfill_changed) when it is missing or different, so no past month is ever created without a confirmed preview.
drop function create_student(text, text, uuid, text, int, text, text, text, date, boolean, jsonb);
create function create_student(
  p_code text, p_name text, p_class uuid, p_section text default null, p_roll int default null,
  p_guardian_name text default null, p_guardian_phone text default null, p_address text default null,
  p_admitted_on date default null, p_fees_next boolean default false, p_fees jsonb default null,
  p_fees_from date default null, p_backfill_total numeric default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := _my_inst_or_forbid(); v_id uuid; v_month date := _this_month();
  v_code text := _text(p_code, 1, 30, 'student_code'); v_name text := _text(p_name, 2, 100, 'name');
  v_on date := _check_admitted_on(coalesce(p_admitted_on, _today()));
  v_from date := _fees_from(v_on, p_fees_from, p_fees_next);
  v_total numeric; v_months int; v_fees jsonb;
begin
  perform _open_class(v_inst, p_class);
  if p_roll is not null and p_roll not between 1 and 99999 then raise exception 'invalid_roll'; end if;
  perform pg_advisory_xact_lock(hashtext('student_code:' || v_inst::text || lower(v_code)));
  if exists (select 1 from students where institution_id = v_inst and lower(student_code) = lower(v_code)) then
    raise exception 'duplicate_student_code';
  end if;
  select coalesce(sum(p.amount), 0), count(distinct p.period) into v_total, v_months from _admission_plan(v_inst, p_class, p_fees, v_from) p;
  if v_from < v_month and v_total > 0 and (p_backfill_total is null or p_backfill_total <> v_total) then
    raise exception 'backfill_changed';
  end if;

  insert into students (institution_id, student_code, full_name, class_id, section, roll, guardian_name, guardian_phone, address, admitted_on)
  values (v_inst, v_code, v_name, p_class, _text(p_section, 0, 20, 'section'), p_roll, _text(p_guardian_name, 0, 100, 'guardian_name'),
          _phone(p_guardian_phone), _text(p_address, 0, 200, 'address'), v_on)
  returning id into v_id;
  insert into student_class_history (institution_id, student_id, to_class_id, kind, effective_month, changed_by)
  values (v_inst, v_id, p_class, 'admission', v_from, auth.uid());
  if p_fees is null then
    insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month)
    select v_inst, v_id, cf.fee_type_id, cf.amount, v_from
      from class_fees cf join fee_types f on f.id = cf.fee_type_id and f.is_active where cf.class_id = p_class;
  else
    insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month)
    select v_inst, v_id, x.id, x.amount, v_from from _fee_list(v_inst, p_fees) l, unnest(l.ids, l.amts) as x(id, amount);
  end if;
  if v_from <= v_month then perform _generate(v_month, v_inst, v_id); end if;

  select coalesce(jsonb_object_agg(f.name, fa.amount order by f.name), '{}') into v_fees
    from fee_assignments fa join fee_types f on f.id = fa.fee_type_id where fa.student_id = v_id;
  perform _audit(v_inst, 'student_create', v_id, jsonb_build_object('name', v_name, 'student_code', v_code,
    'class', (select name from classes where id = p_class), 'admitted_on', v_on, 'fees_from', v_from, 'fees', v_fees,
    'months', case when v_from < v_month then v_months end,
    'total', case when v_from < v_month then v_total::numeric(14,2) end));
  return v_id;
end $$;

-- Profile fields (replaced): the admission date follows the 5-year rule when it changes, and cannot move to a month
-- after a fee already charged (fees never start before admission; past obligations never change).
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
  if p_admitted_on is null then raise exception 'invalid_admitted_on'; end if;
  select * into s from students where id = p_id and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  if s.admitted_on is distinct from p_admitted_on then
    perform _check_admitted_on(p_admitted_on);
    if exists (select 1 from fee_obligations o join fee_assignments fa on fa.id = o.assignment_id join fee_types ft on ft.id = fa.fee_type_id
                where o.student_id = p_id and ft.frequency <> 'opening_balance' and o.period < date_trunc('month', p_admitted_on)::date) then
      raise exception 'admission_after_fees';
    end if;
  end if;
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

-- ───────────────────────── backfill one category for an existing student ─────────────────────────
-- The months a backfill of p_fee from p_starts_on would create, for an ACTIVE student:
--   monthly : p_starts_on … the month before the category's next assignment (or open-ended when the student has none),
--             charged now up to the current month; refused when any of those months is already charged.
--   one-time: just p_starts_on (admission-only: only the admission month, and only once).
-- p_starts_on: first of a month, not before the admission month, not after the current month.
-- Amount: p_amount, else the student's current amount for the category, else the class default, else the category's.
create or replace function _backfill_plan(p_inst uuid, p_student uuid, p_fee uuid, p_starts_on date, p_amount numeric,
  out amount numeric, out months date[], out end_month date)
language plpgsql stable security definer set search_path = public as $$
declare s students%rowtype; f fee_types%rowtype; v_month date := _this_month(); v_adm date; v_next date;
begin
  select * into s from students where id = p_student and institution_id = p_inst;
  if not found then raise exception 'not_found'; end if;
  if s.status <> 'active' then raise exception 'student_not_active'; end if;
  select * into f from fee_types where id = p_fee and institution_id = p_inst and is_active;
  if not found or f.frequency not in ('monthly', 'one_time') then raise exception 'invalid_fee_type'; end if;
  v_adm := date_trunc('month', s.admitted_on)::date;
  if p_starts_on is null or p_starts_on <> date_trunc('month', p_starts_on)::date or p_starts_on > v_month then raise exception 'invalid_month'; end if;
  if p_starts_on < v_adm then raise exception 'before_admission'; end if;
  if f.admission_only and p_starts_on <> v_adm then raise exception 'admission_only'; end if;
  amount := _check_amount(coalesce(p_amount,
    (select fa.amount from fee_assignments fa where fa.student_id = p_student and fa.fee_type_id = p_fee and fa.is_active
      order by fa.start_month desc limit 1),
    (select cf.amount from class_fees cf where cf.class_id = s.class_id and cf.fee_type_id = p_fee),
    f.default_amount));

  if f.frequency = 'one_time' then
    if exists (select 1 from fee_assignments fa where fa.student_id = p_student and fa.fee_type_id = p_fee
                and ((fa.start_month = p_starts_on and fa.is_active)
                     or (f.admission_only and fa.is_active)
                     or exists (select 1 from fee_obligations o where o.assignment_id = fa.id and (f.admission_only or o.period = p_starts_on)))) then
      raise exception 'already_charged';
    end if;
    months := array[p_starts_on]; end_month := p_starts_on;
    return;
  end if;

  if exists (select 1 from fee_assignments fa where fa.student_id = p_student and fa.fee_type_id = p_fee and fa.start_month < p_starts_on
              and (fa.end_month is null or fa.end_month >= p_starts_on)
              and (fa.is_active or exists (select 1 from fee_obligations o where o.assignment_id = fa.id and o.period >= p_starts_on))) then
    raise exception 'already_charged';
  end if;
  select min(fa.start_month) into v_next from fee_assignments fa
   where fa.student_id = p_student and fa.fee_type_id = p_fee and fa.start_month >= p_starts_on
     and (fa.is_active or exists (select 1 from fee_obligations o where o.assignment_id = fa.id));
  if v_next = p_starts_on then raise exception 'already_charged'; end if;
  end_month := case when v_next is not null then (v_next - interval '1 month')::date end;
  select array_agg(g::date order by g) into months
    from generate_series(p_starts_on, least(coalesce(end_month, v_month), v_month), interval '1 month') g;
  if exists (select 1 from fee_obligations o join fee_assignments fa on fa.id = o.assignment_id
              where o.student_id = p_student and fa.fee_type_id = p_fee and o.period = any (months)) then
    raise exception 'already_charged';
  end if;
end $$;
revoke all on function _backfill_plan(uuid, uuid, uuid, date, numeric) from public, anon, authenticated;

create or replace function _backfill_json(p_student uuid, p_fee uuid, p_starts_on date, p_amount numeric, p_months date[], p_end date)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'student', s.full_name, 'admitted_on', s.admitted_on, 'fee_type_id', f.id, 'name', f.name, 'name_bn', f.name_bn,
    'frequency', f.frequency, 'amount', p_amount::numeric(12,2)::text, 'starts_on', p_starts_on, 'end_month', p_end,
    'continues', f.frequency = 'monthly' and p_end is null,
    'months', to_jsonb(p_months), 'count', cardinality(p_months),
    'total', (p_amount * cardinality(p_months))::numeric(14,2)::text)
  from students s, fee_types f where s.id = p_student and f.id = p_fee;
$$;
revoke all on function _backfill_json(uuid, uuid, date, numeric, date[], date) from public, anon, authenticated;

-- Read-only: what backfill_fee would create (nothing is written).
create function preview_backfill(p_student uuid, p_fee uuid, p_starts_on date, p_amount numeric default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); r record;
begin
  select * into r from _backfill_plan(v_inst, p_student, p_fee, p_starts_on, p_amount);
  return _backfill_json(p_student, p_fee, p_starts_on, r.amount, r.months, r.end_month);
end $$;

-- Creates the previewed months in one transaction (one assignment + its obligations), audited. p_expected_total is the
-- preview's total: refused (backfill_changed) if the plan is different now.
create function backfill_fee(p_student uuid, p_fee uuid, p_starts_on date, p_expected_total numeric, p_amount numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); r record; v_total numeric; v_aid uuid; v_n int; s students%rowtype; v_out jsonb;
begin
  select * into s from students where id = p_student and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  select * into r from _backfill_plan(v_inst, p_student, p_fee, p_starts_on, p_amount);
  v_total := r.amount * cardinality(r.months);
  if p_expected_total is null or p_expected_total <> v_total then raise exception 'backfill_changed'; end if;
  insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month, end_month)
  values (v_inst, p_student, p_fee, r.amount, p_starts_on, r.end_month)
  on conflict (student_id, fee_type_id, start_month) do update
    set amount = excluded.amount, end_month = excluded.end_month, is_active = true, ended_reason = null, updated_at = now()
  returning id into v_aid;
  perform _generate(_this_month(), v_inst, p_student);
  select count(*)::int into v_n from fee_obligations where assignment_id = v_aid;
  if v_n <> cardinality(r.months) then raise exception 'backfill_changed'; end if;
  v_out := _backfill_json(p_student, p_fee, p_starts_on, r.amount, r.months, r.end_month);
  perform _audit(v_inst, 'fee_backfill', p_student, jsonb_build_object('name', s.full_name, 'fee', v_out->>'name',
    'from', p_starts_on, 'to', r.months[cardinality(r.months)], 'months', v_n, 'amount', r.amount, 'total', v_total::numeric(14,2)));
  return v_out;
end $$;

-- A student's own fee (replaced): an admission-only category is added by hand only when the ADMISSION DATE is in this
-- month (Asia/Dhaka); for an earlier admission the profile opens the backfill preview instead (backfill_fee).
-- The system "Previous balance" category can never be set here.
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
  if not found or f.frequency = 'opening_balance' then raise exception 'invalid_fee_type'; end if;
  if p_amount is not null then
    perform _check_amount(p_amount);
    if not f.is_active then raise exception 'invalid_fee_type'; end if;
    if f.admission_only and date_trunc('month', s.admitted_on)::date <> v_month then raise exception 'admission_only'; end if;
  end if;

  if f.frequency = 'monthly' then
    v_eff := (v_month + interval '1 month')::date;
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

-- ───────────────────────── Previous balance (opening balance) ─────────────────────────
-- For a student whose month-by-month history before Kosh is unknown: one amount + a note. Any status (a student who
-- left can still owe). The obligation's month is the month before everything else the student owes, so a payment clears
-- it first. One per student: a wrong one is waived (with a reason) and then a new one may be added.
create function add_opening_balance(p_student uuid, p_amount numeric, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); s students%rowtype; v_fee uuid; v_note text := _text(p_note, 3, 300, 'note');
  v_period date; v_aid uuid; v_oid uuid;
begin
  perform _check_amount(p_amount);
  select * into s from students where id = p_student and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  perform 1 from institutions where id = v_inst for update;   -- one system category per institution, even with two clicks
  select id into v_fee from fee_types where institution_id = v_inst and frequency = 'opening_balance';
  if v_fee is null then
    if exists (select 1 from fee_types where institution_id = v_inst and lower(name) = lower('Previous balance')) then
      raise exception 'system_fee_name_taken';
    end if;
    perform set_config('kosh.system_fee', 'on', true);
    insert into fee_types (institution_id, name, name_bn, frequency, default_amount, is_active)
    values (v_inst, 'Previous balance', 'আগের বকেয়া', 'opening_balance', 1, false) returning id into v_fee;
    perform set_config('kosh.system_fee', 'off', true);
  end if;
  if exists (select 1 from fee_obligations o join fee_assignments fa on fa.id = o.assignment_id
              where o.student_id = p_student and fa.fee_type_id = v_fee
                and not exists (select 1 from fee_waivers w where w.obligation_id = o.id)) then
    raise exception 'opening_exists';
  end if;
  select (least(date_trunc('month', s.admitted_on)::date, _this_month(),
                coalesce((select min(o.period) from fee_obligations o where o.student_id = p_student), _this_month()))
          - interval '1 month')::date into v_period;
  insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month, end_month)
  values (v_inst, p_student, v_fee, p_amount, v_period, v_period) returning id into v_aid;
  insert into fee_obligations (institution_id, assignment_id, student_id, period, amount_due)
  values (v_inst, v_aid, p_student, v_period, p_amount) returning id into v_oid;
  perform _audit(v_inst, 'opening_balance_add', p_student, jsonb_build_object('name', s.full_name, 'amount', p_amount::numeric(12,2),
    'note', v_note, 'month', v_period));
  return v_oid;
end $$;

-- ───────────────────────── waiver ─────────────────────────
-- Waives what is still unpaid on one obligation (a part-paid month keeps its payments). Reason ≥ 10 characters.
-- Locks the student's obligations like record_payment, so a payment and a waiver can never both take the same taka.
create function waive_obligation(p_obligation uuid, p_reason text)
returns text language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); o fee_obligations%rowtype; v_reason text := _text(p_reason, 0, 300, 'reason');
  v_out numeric; v_fee text; v_name text;
begin
  if v_reason is null or length(v_reason) < 10 then raise exception 'reason_too_short'; end if;
  select * into o from fee_obligations where id = p_obligation and institution_id = v_inst;
  if not found then raise exception 'not_found'; end if;
  perform 1 from fee_obligations where institution_id = v_inst and student_id = o.student_id for update;
  select amount_outstanding into v_out from v_obligation_balances where obligation_id = p_obligation;
  if v_out is null or v_out <= 0 then raise exception 'nothing_to_waive'; end if;
  insert into fee_waivers (institution_id, obligation_id, student_id, amount, reason, created_by)
  values (v_inst, p_obligation, o.student_id, v_out, v_reason, auth.uid());
  select ft.name into v_fee from fee_assignments fa join fee_types ft on ft.id = fa.fee_type_id where fa.id = o.assignment_id;
  select full_name into v_name from students where id = o.student_id;
  perform _audit(v_inst, 'obligation_waive', o.student_id, jsonb_build_object('name', v_name, 'fee', v_fee, 'month', o.period,
    'amount', v_out, 'reason', v_reason));
  return v_out::numeric(12,2)::text;
end $$;

-- ───────────────────────── reads (security invoker: RLS decides) ─────────────────────────
-- Settings → Classes: dues now net of waivers (020c's query + waivers).
create or replace function class_summary(p_inst uuid default null)
returns table (class_id uuid, active_students int, total_students int, outstanding numeric)
language sql stable security invoker set search_path = public as $$
  with st as (
    select s.class_id, count(*) filter (where s.status = 'active')::int as active, count(*)::int as total
      from students s where s.class_id is not null and (p_inst is null or s.institution_id = p_inst) group by s.class_id),
  due as (
    select s.class_id, sum(o.amount_due) as amt
      from fee_obligations o join students s on s.id = o.student_id and s.institution_id = o.institution_id
     where s.class_id is not null and (p_inst is null or o.institution_id = p_inst) group by s.class_id),
  paid as (
    select s.class_id, sum(a.amount) as amt
      from payment_allocations a
      join payments p on p.id = a.payment_id and p.status = 'confirmed'
      join fee_obligations o on o.id = a.obligation_id
      join students s on s.id = o.student_id and s.institution_id = o.institution_id
     where s.class_id is not null and (p_inst is null or a.institution_id = p_inst) group by s.class_id),
  waived as (
    select s.class_id, sum(w.amount) as amt
      from fee_waivers w join students s on s.id = w.student_id and s.institution_id = w.institution_id
     where s.class_id is not null and (p_inst is null or w.institution_id = p_inst) group by s.class_id)
  select c.id, coalesce(st.active, 0), coalesce(st.total, 0),
         (coalesce(due.amt, 0) - coalesce(paid.amt, 0) - coalesce(waived.amt, 0))::numeric(14,2)
    from classes c left join st on st.class_id = c.id left join due on due.class_id = c.id
    left join paid on paid.class_id = c.id left join waived on waived.class_id = c.id
   where p_inst is null or c.institution_id = p_inst;
$$;

-- Students page header and class cards, in ONE query: status counts, sections, per class (active students, dues of the
-- students in it), the institution's total due and how many students owe. Per-student balances are computed once.
create function student_overview(p_inst uuid default null) returns jsonb
language sql stable security invoker set search_path = public as $$
  with st as (
    select s.id, s.class_id, s.status, s.section from students s where p_inst is null or s.institution_id = p_inst),
  due as (
    select o.student_id, sum(o.amount_due) as amt from fee_obligations o where p_inst is null or o.institution_id = p_inst group by o.student_id),
  paid as (
    select o.student_id, sum(a.amount) as amt
      from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
      join fee_obligations o on o.id = a.obligation_id
     where p_inst is null or a.institution_id = p_inst group by o.student_id),
  waived as (
    select w.student_id, sum(w.amount) as amt from fee_waivers w where p_inst is null or w.institution_id = p_inst group by w.student_id),
  bal as (
    select st.*, (coalesce(due.amt, 0) - coalesce(paid.amt, 0) - coalesce(waived.amt, 0)) as out
      from st left join due on due.student_id = st.id left join paid on paid.student_id = st.id left join waived on waived.student_id = st.id),
  cls as (
    select c.id, c.name, c.name_bn, c.level, c.sort_order,
           count(b.id) filter (where b.status = 'active')::int as active,
           coalesce(sum(b.out) filter (where b.out > 0), 0)::numeric(14,2) as due
      from classes c left join bal b on b.class_id = c.id
     where (p_inst is null or c.institution_id = p_inst) and c.archived_at is null
     group by c.id)
  select jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from st group by status) x), '{}'),
    'sections', coalesce((select jsonb_agg(section order by section) from (select distinct section from st where section is not null limit 100) y), '[]'),
    'classes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'name_bn', name_bn, 'level', level,
                 'active', active, 'due', due::text) order by sort_order nulls last, name) from cls where active > 0 or due > 0), '[]'),
    'total_due', (select coalesce(sum(out) filter (where out > 0), 0)::numeric(14,2)::text from bal),
    'students_with_due', (select count(*) filter (where out > 0) from bal));
$$;

-- One page of the students list (replaced): each row also has its due items, oldest due month and last payment;
-- p_dues_only keeps students who owe something (any status tab). Same structure as 020b (see there).
drop function student_list(uuid, text, student_status, text, int, int, uuid);
drop function _student_list_sql(uuid, text, student_status, text, uuid);
create function _student_list_sql(p_class uuid, p_section text, p_status student_status, p_q text, p_inst uuid, p_dues_only boolean)
returns text language sql immutable set search_path = public as $$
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
    || case when coalesce(p_dues_only, false) then '
       and exists (select 1 from fee_obligations o where o.institution_id = s.institution_id and o.student_id = s.id
                    and o.amount_due > coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id
                                                  and p.status = ''confirmed'' where a.obligation_id = o.id), 0)
                                     + coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0))'
       else '' end
    || '
     order by c.sort_order nulls last, c.name, s.section nulls last, s.roll nulls last, s.full_name, s.id
     limit $7 offset $8)
  select f.id, f.student_code, f.full_name, f.class_id, f.section, f.roll, f.guardian_name, f.guardian_phone, f.status,
         coalesce(d.outstanding, 0)::numeric(14,2), coalesce(d.items, 0)::int, d.oldest, lp.paid_at, f.total
    from f
    left join lateral (
      select sum(b.out) filter (where b.out > 0) as outstanding, count(*) filter (where b.out > 0) as items,
             min(b.period) filter (where b.out > 0) as oldest
        from (select o.period, o.amount_due
                     - coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id
                                  and p.status = ''confirmed'' where a.obligation_id = o.id), 0)
                     - coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0) as out
                from fee_obligations o where o.institution_id = f.institution_id and o.student_id = f.id) b) d on true
    left join lateral (select max(p.paid_at) as paid_at from payments p
                        where p.institution_id = f.institution_id and p.student_id = f.id and p.status = ''confirmed'') lp on true
   order by f.c_order nulls last, f.c_name, f.section nulls last, f.roll nulls last, f.full_name, f.id';
$$;

create function student_list(
  p_class uuid default null, p_section text default null, p_status student_status default null, p_q text default null,
  p_limit int default 50, p_offset int default 0, p_inst uuid default null, p_dues_only boolean default false
) returns table (id uuid, student_code text, full_name text, class_id uuid, section text, roll int, guardian_name text,
                 guardian_phone text, status student_status, outstanding numeric, due_items int, oldest_due date,
                 last_paid_at timestamptz, total bigint)
language plpgsql stable security invoker set search_path = public as $$
declare
  v_q text := nullif(trim(coalesce(p_q, '')), '');
  v_like text := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_phone text := '%' || regexp_replace(coalesce(p_q, ''), '\D', '', 'g') || '%';
begin
  return query execute _student_list_sql(p_class, nullif(trim(p_section), ''), p_status, v_q, p_inst, p_dues_only)
    using p_inst, p_class, nullif(trim(p_section), ''), p_status, v_like, v_phone,
          least(greatest(coalesce(p_limit, 50), 1), 100), greatest(coalesce(p_offset, 0), 0);
end $$;

-- Everything the profile shows except the payments page, in one query (replaced). All money as NUMERIC; totals here.
--   dues        : newest 240 obligations with paid / waived / outstanding and the last receipt that paid them
--   totals      : charged, paid, waived, outstanding, items due, oldest due month, first month charged
--   due_summary : per category that is owed: months/items, first and last month, total (the profile's due line)
--   due_items   : what is due, oldest first (max 36)
--   last_payment: latest confirmed payment
create or replace function student_profile(p_id uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  with s as (select * from students where id = p_id),
  ob as (
    select o.id, o.period, o.amount_due, fa.fee_type_id, ft.name, ft.name_bn, ft.frequency,
           coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
                      where a.obligation_id = o.id), 0) as paid,
           coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0) as waived
      from s join fee_obligations o on o.institution_id = s.institution_id and o.student_id = s.id
      join fee_assignments fa on fa.id = o.assignment_id join fee_types ft on ft.id = fa.fee_type_id),
  b as (select ob.*, ob.amount_due - ob.paid - ob.waived as out from ob)
  select jsonb_build_object(
    'student', to_jsonb(s) || jsonb_build_object('class_name', c.name, 'class_name_bn', c.name_bn, 'class_archived', c.archived_at is not null,
      'admitted_this_month', date_trunc('month', s.admitted_on)::date = _this_month(),
      'admission_month', date_trunc('month', s.admitted_on)::date),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('id', fa.id, 'fee_type_id', fa.fee_type_id, 'name', ft.name, 'name_bn', ft.name_bn,
        'frequency', ft.frequency, 'admission_only', ft.admission_only,
        'amount', fa.amount, 'start_month', fa.start_month, 'end_month', fa.end_month, 'is_active', fa.is_active, 'ended_reason', fa.ended_reason)
        order by (fa.is_active and (fa.end_month is null or fa.end_month >= _this_month())) desc, ft.name, fa.start_month desc)
      from fee_assignments fa join fee_types ft on ft.id = fa.fee_type_id where fa.student_id = s.id), '[]'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', h.kind, 'from', fc.name, 'from_bn', fc.name_bn, 'to', tc.name, 'to_bn', tc.name_bn,
        'month', h.effective_month, 'reason', h.reason, 'at', h.changed_at) order by h.changed_at desc)
      from (select * from student_class_history where student_id = s.id order by changed_at desc limit 50) h
      left join classes fc on fc.id = h.from_class_id left join classes tc on tc.id = h.to_class_id), '[]'),
    'dues', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'period', x.period, 'fee_type_id', x.fee_type_id, 'name', x.name,
        'name_bn', x.name_bn, 'frequency', x.frequency, 'due', x.amount_due, 'paid', x.paid, 'waived', x.waived, 'outstanding', x.out,
        'receipt', r.receipt_no, 'receipt_id', r.id, 'paid_at', r.paid_at) order by x.period desc, x.name)
      from (select * from b order by period desc, name limit 240) x
      left join lateral (select p.id, p.receipt_no, p.paid_at from payment_allocations a join payments p on p.id = a.payment_id and p.status = 'confirmed'
                          where a.obligation_id = x.id order by p.paid_at desc limit 1) r on true), '[]'),
    'totals', (select jsonb_build_object('due', coalesce(sum(amount_due), 0)::numeric(14,2), 'paid', coalesce(sum(paid), 0)::numeric(14,2),
        'waived', coalesce(sum(waived), 0)::numeric(14,2), 'outstanding', coalesce(sum(out) filter (where out > 0), 0)::numeric(14,2),
        'items', count(*) filter (where out > 0), 'oldest', min(period) filter (where out > 0), 'first', min(period)) from b),
    'due_summary', coalesce((select jsonb_agg(jsonb_build_object('fee_type_id', fee_type_id, 'name', name, 'name_bn', name_bn,
        'frequency', frequency, 'count', n, 'first', first, 'last', last, 'total', total)
        order by (frequency = 'monthly') desc, first, name)
      from (select fee_type_id, name, name_bn, frequency, count(*) as n, min(period) as first, max(period) as last,
                   sum(out)::numeric(14,2) as total from b where out > 0 group by fee_type_id, name, name_bn, frequency) g), '[]'),
    'due_items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'period', period, 'name', name, 'name_bn', name_bn,
        'frequency', frequency, 'outstanding', out, 'part', paid > 0) order by period, name)
      from (select * from b where out > 0 order by period, name limit 36) d), '[]'),
    'last_payment', (select jsonb_build_object('id', p.id, 'receipt', p.receipt_no, 'amount', p.amount, 'paid_at', p.paid_at, 'method', p.method)
      from payments p where p.institution_id = s.institution_id and p.student_id = s.id and p.status = 'confirmed'
      order by p.paid_at desc limit 1),
    'this_month', _this_month()
  )
  from s left join classes c on c.id = s.class_id;
$$;

do $$ declare f text; begin
  foreach f in array array[
    'preview_admission(uuid, date, date, jsonb, boolean)',
    'create_student(text, text, uuid, text, int, text, text, text, date, boolean, jsonb, date, numeric)',
    'update_student(uuid, text, text, text, int, text, text, text, date)',
    'preview_backfill(uuid, uuid, date, numeric)', 'backfill_fee(uuid, uuid, date, numeric, numeric)',
    'set_student_fee(uuid, uuid, numeric, date)', 'add_opening_balance(uuid, numeric, text)', 'waive_obligation(uuid, text)',
    'class_summary(uuid)', 'student_overview(uuid)',
    'student_list(uuid, text, student_status, text, int, int, uuid, boolean)',
    '_student_list_sql(uuid, text, student_status, text, uuid, boolean)', 'student_profile(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
