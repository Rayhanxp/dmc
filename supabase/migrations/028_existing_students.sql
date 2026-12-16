-- 028: existing students onboarding (5.3d; plan: docs/plans/phase-5-3d-onboarding.md).
--
-- 1. "Existing student" mode for one admission (Add student dialog): create_student / preview_admission get
--    p_existing. In that mode no admission-only category is charged (refused when one is listed), fees start in the
--    CURRENT month unless another month is given, and the real admission date is still stored.
-- 2. Bulk import (≤ 500 rows): preview_student_import (read-only, one error code per row) and import_students (one
--    transaction, all or nothing, audited). Idempotent twice over:
--      * the request id is the import batch id: a repeat with the same id returns the first result (bulk_requests);
--      * the natural key class + section + roll + name (case and extra spaces ignored): a row whose student is already
--        there is shown as "already there" and skipped, so uploading the same file again creates nothing.
--    No admission fee: an imported student gets the class's MONTHLY categories only (admission-only and other one-time
--    categories are never charged by the import). "Previous balance" → one opening-balance obligation per student
--    (024's _opening_balance). Fees starting before the current month need p_past_ok (the preview's tick) and the
--    preview's total.
-- Applied migrations are not edited: create_student / preview_admission are dropped and created again with one more
-- parameter at the end (default false), so the older call shapes still work.

-- ───────────────────────── bulk request kinds ─────────────────────────
alter table bulk_requests drop constraint bulk_requests_kind_check;
alter table bulk_requests add constraint bulk_requests_kind_check check (kind in ('class_waive', 'opening_bulk', 'student_import'));

-- Lookups by import batch (the batch id is kept on the admission row of the class history).
create index if not exists student_class_history_batch_idx on student_class_history (batch_id) where batch_id is not null;

-- ───────────────────────── existing-student mode (one student) ─────────────────────────
-- The fee list for an existing student: the class defaults without admission-only categories, or the given list,
-- refused (admission_only) when it names one.
create or replace function _existing_fees(p_inst uuid, p_class uuid, p_fees jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if p_fees is null then
    select coalesce(jsonb_agg(jsonb_build_object('fee_type_id', cf.fee_type_id, 'amount', cf.amount::text) order by f.name), '[]')
      into v
      from class_fees cf join fee_types f on f.id = cf.fee_type_id and f.is_active and not f.admission_only
     where cf.class_id = p_class and cf.institution_id = p_inst;
    return v;
  end if;
  if jsonb_typeof(p_fees) = 'array' and exists (
      select 1 from jsonb_array_elements(p_fees) e join fee_types f on f.institution_id = p_inst and f.id::text = e->>'fee_type_id'
       where f.admission_only) then
    raise exception 'admission_only';
  end if;
  return p_fees;
end $$;
revoke all on function _existing_fees(uuid, uuid, jsonb) from public, anon, authenticated;

drop function preview_admission(uuid, date, date, jsonb, boolean);
create function preview_admission(p_class uuid, p_admitted_on date, p_fees_from date default null, p_fees jsonb default null,
  p_fees_next boolean default false, p_existing boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v_on date := _check_admitted_on(coalesce(p_admitted_on, _today()));
  v_from date; v_fees jsonb := p_fees; v_out jsonb;
begin
  perform _open_class(v_inst, p_class);
  if coalesce(p_existing, false) then
    v_fees := _existing_fees(v_inst, p_class, p_fees);
    v_from := _fees_from(v_on, coalesce(p_fees_from, case when coalesce(p_fees_next, false) then null else _this_month() end), p_fees_next);
  else
    v_from := _fees_from(v_on, p_fees_from, p_fees_next);
  end if;
  with p as (select * from _admission_plan(v_inst, p_class, v_fees, v_from)),
  m as (select period, sum(amount) as amount,
               jsonb_agg(jsonb_build_object('name', name, 'name_bn', name_bn, 'amount', amount::numeric(12,2)::text) order by name) as items
          from p group by period)
  select jsonb_build_object(
    'admitted_on', v_on, 'fees_from', v_from, 'this_month', _this_month(), 'existing', coalesce(p_existing, false),
    'months', coalesce((select jsonb_agg(jsonb_build_object('period', period, 'amount', amount::numeric(12,2)::text, 'items', items) order by period) from m), '[]'),
    'count', (select count(*) from m),
    'past', (select count(*) from m where period < _this_month()),
    'per_month', (select case when count(distinct amount) = 1 then min(amount)::numeric(12,2)::text end from m),
    'total', (select coalesce(sum(amount), 0)::numeric(14,2)::text from p))
  into v_out;
  return v_out;
end $$;

drop function create_student(text, text, uuid, text, int, text, text, text, date, boolean, jsonb, date, numeric);
create function create_student(
  p_code text, p_name text, p_class uuid, p_section text default null, p_roll int default null,
  p_guardian_name text default null, p_guardian_phone text default null, p_address text default null,
  p_admitted_on date default null, p_fees_next boolean default false, p_fees jsonb default null,
  p_fees_from date default null, p_backfill_total numeric default null, p_existing boolean default false
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_inst uuid := _my_inst_or_forbid(); v_id uuid; v_month date := _this_month();
  v_code text := _text(p_code, 1, 30, 'student_code'); v_name text := _text(p_name, 2, 100, 'name');
  v_on date := _check_admitted_on(coalesce(p_admitted_on, _today()));
  v_existing boolean := coalesce(p_existing, false);
  v_from date; v_list jsonb := p_fees;
  v_total numeric; v_months int; v_fees jsonb;
begin
  perform _open_class(v_inst, p_class);
  if v_existing then
    v_list := _existing_fees(v_inst, p_class, p_fees);
    v_from := _fees_from(v_on, coalesce(p_fees_from, case when coalesce(p_fees_next, false) then null else v_month end), p_fees_next);
  else
    v_from := _fees_from(v_on, p_fees_from, p_fees_next);
  end if;
  if p_roll is not null and p_roll not between 1 and 99999 then raise exception 'invalid_roll'; end if;
  perform pg_advisory_xact_lock(hashtext('student_code:' || v_inst::text || lower(v_code)));
  if exists (select 1 from students where institution_id = v_inst and lower(student_code) = lower(v_code)) then
    raise exception 'duplicate_student_code';
  end if;
  select coalesce(sum(p.amount), 0), count(distinct p.period) into v_total, v_months from _admission_plan(v_inst, p_class, v_list, v_from) p;
  if v_from < v_month and v_total > 0 and (p_backfill_total is null or p_backfill_total <> v_total) then
    raise exception 'backfill_changed';
  end if;

  insert into students (institution_id, student_code, full_name, class_id, section, roll, guardian_name, guardian_phone, address, admitted_on)
  values (v_inst, v_code, v_name, p_class, _text(p_section, 0, 20, 'section'), p_roll, _text(p_guardian_name, 0, 100, 'guardian_name'),
          _phone(p_guardian_phone), _text(p_address, 0, 200, 'address'), v_on)
  returning id into v_id;
  insert into student_class_history (institution_id, student_id, to_class_id, kind, effective_month, changed_by)
  values (v_inst, v_id, p_class, 'admission', v_from, auth.uid());
  if v_list is null then
    insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month)
    select v_inst, v_id, cf.fee_type_id, cf.amount, v_from
      from class_fees cf join fee_types f on f.id = cf.fee_type_id and f.is_active where cf.class_id = p_class;
  else
    insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month)
    select v_inst, v_id, x.id, x.amount, v_from from _fee_list(v_inst, v_list) l, unnest(l.ids, l.amts) as x(id, amount);
  end if;
  if v_from <= v_month then perform _generate(v_month, v_inst, v_id); end if;

  select coalesce(jsonb_object_agg(f.name, fa.amount order by f.name), '{}') into v_fees
    from fee_assignments fa join fee_types f on f.id = fa.fee_type_id where fa.student_id = v_id;
  perform _audit(v_inst, 'student_create', v_id, jsonb_build_object('name', v_name, 'student_code', v_code,
    'class', (select name from classes where id = p_class), 'admitted_on', v_on, 'fees_from', v_from, 'fees', v_fees,
    'existing', case when v_existing then true end,
    'months', case when v_from < v_month then v_months end,
    'total', case when v_from < v_month then v_total::numeric(14,2) end));
  return v_id;
end $$;

-- ───────────────────────── bulk import ─────────────────────────
-- Parsers that never raise: null when the text is not a valid value (the row then gets an error code).
create or replace function _try_date(p text) returns date language plpgsql immutable as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return p::date;
exception when others then return null;
end $$;
create or replace function _try_month(p text) returns date language plpgsql immutable as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}$' then return null; end if;
  return (p || '-01')::date;
exception when others then return null;
end $$;
create or replace function _try_money(p text) returns numeric language sql immutable as $$
  select case when p ~ '^\d{1,8}(\.\d{1,2})?$' and p::numeric <= 10000000 then p::numeric end;
$$;
create or replace function _try_phone(p text) returns text language sql immutable as $$
  select case when v = '' then '' when v ~ '^01[3-9][0-9]{8}$' then v end
    from (select regexp_replace(regexp_replace(coalesce(p, ''), '[\s\-()]', '', 'g'), '^\+?88', '') as v) x;
$$;
create or replace function _norm(p text) returns text language sql immutable as $$
  select nullif(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g'), '');
$$;
revoke all on function _try_date(text), _try_month(text), _try_money(text), _try_phone(text), _norm(text) from public, anon, authenticated;

-- Rows [{code, name, class, section, roll, phone, admitted_on, fee_start, monthly_fee, previous_balance}] (≤ 500, all
-- text; dates YYYY-MM-DD, months YYYY-MM). One row out per row in, with an error code or null, and `existing_id` when
-- the student is already there (natural key; skipped, not an error). Nothing is written.
--   per_month: what the row's monthly categories add up to; months_now / charges: months created now (fee start …
--   the current month) and their total; past_months / past_total: the part before the current month.
create or replace function _import_rows(p_inst uuid, p_rows jsonb)
returns table (line int, code text, name text, class_id uuid, class_name text, class_name_bn text, section text, roll int,
  phone text, admitted_on date, fee_start date, monthly_amount numeric, per_month numeric, previous_balance numeric,
  existing_id uuid, months_now int, charges numeric, past_months int, past_total numeric, error text)
language plpgsql stable security definer set search_path = public as $$
declare v_month date := _this_month(); v_today date := _today();
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'no_rows'; end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'too_many_rows'; end if;
  return query
  with r as (
    select e.ord::int as ln, _norm(e.v->>'code') as code, _norm(e.v->>'name') as name, _norm(e.v->>'class') as cls,
           _norm(e.v->>'section') as section, _norm(e.v->>'roll') as roll_t, _norm(e.v->>'phone') as phone_t,
           _norm(e.v->>'admitted_on') as adm_t, _norm(e.v->>'fee_start') as from_t,
           _norm(e.v->>'monthly_fee') as fee_t, _norm(e.v->>'previous_balance') as bal_t
      from jsonb_array_elements(p_rows) with ordinality e(v, ord)),
  p as (
    select r.*,
           (select array_agg(c.id) from classes c where c.institution_id = p_inst and c.archived_at is null
              and (lower(c.name) = lower(r.cls) or lower(c.name_bn) = lower(r.cls))) as cls_ids,
           case when r.roll_t ~ '^\d{1,5}$' and r.roll_t::int between 1 and 99999 then r.roll_t::int end as roll,
           _try_phone(r.phone_t) as phone,
           _try_date(r.adm_t) as adm, _try_month(r.from_t) as fs,
           _try_money(r.fee_t) as fee, _try_money(r.bal_t) as bal
      from r),
  c as (
    select p.*, case when cardinality(p.cls_ids) = 1 then p.cls_ids[1] end as cid,
           coalesce(p.adm, least(p.fs, v_today)) as adm_on
      from p),
  f as (   -- the class's monthly categories (no admission-only / one-time ones)
    select c.ln, count(cf.*) as n_monthly, coalesce(sum(cf.amount), 0) as class_monthly
      from c left join class_fees cf on cf.class_id = c.cid and cf.institution_id = p_inst
             and exists (select 1 from fee_types ft where ft.id = cf.fee_type_id and ft.is_active and ft.frequency = 'monthly' and not ft.admission_only)
     group by c.ln),
  k as (
    select c.*, f.n_monthly, f.class_monthly,
           case when c.fee is not null and c.fee > 0 then c.fee else f.class_monthly end as pm,
           (select s.id from students s where s.institution_id = p_inst and s.class_id = c.cid and s.roll = c.roll
               and coalesce(lower(s.section), '') = coalesce(lower(c.section), '')
               and lower(regexp_replace(trim(s.full_name), '\s+', ' ', 'g')) = lower(c.name)
             order by s.created_at limit 1) as sid,
           count(*) over (partition by c.cid, lower(coalesce(c.section, '')), c.roll, lower(c.name)) as dup,
           count(*) filter (where c.code is not null) over (partition by lower(c.code)) as dup_code
      from c join f on f.ln = c.ln),
  m as (
    select k.*,
           case when k.fs is not null and k.fs <= v_month then (extract(year from age(v_month, k.fs)) * 12 + extract(month from age(v_month, k.fs)))::int + 1 else 0 end as mnow
      from k)
  select m.ln, m.code, m.name, m.cid, cl.name, cl.name_bn, m.section, m.roll, nullif(m.phone, ''), m.adm_on, m.fs,
         case when m.fee > 0 then m.fee end, m.pm, case when m.bal > 0 then m.bal end, m.sid,
         m.mnow, (m.pm * m.mnow)::numeric(14,2), greatest(m.mnow - 1, 0), (m.pm * greatest(m.mnow - 1, 0))::numeric(14,2),
         case
           when m.name is null then 'name_required'
           when length(m.name) < 2 or length(m.name) > 100 then 'invalid_name'
           when m.cls is null then 'class_required'
           when coalesce(cardinality(m.cls_ids), 0) = 0 then 'unknown_class'
           when cardinality(m.cls_ids) > 1 then 'ambiguous_class'
           when m.section is not null and length(m.section) > 20 then 'invalid_section'
           when m.roll_t is null then 'roll_required'
           when m.roll is null then 'invalid_roll'
           when m.phone is null then 'invalid_phone'
           when m.code is not null and length(m.code) > 30 then 'invalid_student_code'
           when m.from_t is null then 'fee_start_required'
           when m.fs is null or m.fs > (v_month + interval '1 month')::date then 'invalid_month'
           when m.adm_t is not null and m.adm is null then 'invalid_admitted_on'
           when m.adm_on > v_today or m.adm_on < (v_today - interval '5 years')::date then 'invalid_admitted_on'
           when m.fs < date_trunc('month', m.adm_on)::date then 'before_admission'
           when m.fee_t is not null and (m.fee is null or m.fee <= 0) then 'invalid_amount'
           when m.fee_t is not null and m.n_monthly = 0 then 'no_monthly_fee'
           when m.fee_t is not null and m.n_monthly > 1 then 'monthly_fee_ambiguous'
           when m.bal_t is not null and m.bal is null then 'invalid_balance'
           when m.dup > 1 then 'duplicate_row'
           when m.sid is not null then null      -- already there: skipped, whatever its code
           when m.dup_code > 1 then 'duplicate_code_in_file'
           when m.code is not null and exists (select 1 from students s where s.institution_id = p_inst and lower(s.student_code) = lower(m.code))
             then 'duplicate_student_code'
         end
    from m left join classes cl on cl.id = m.cid
   order by m.ln;
end $$;
revoke all on function _import_rows(uuid, jsonb) from public, anon, authenticated;

create function preview_student_import(p_rows jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v jsonb;
begin
  with r as (select * from _import_rows(v_inst, p_rows)),
  n as (select * from r where error is null and existing_id is null),
  pm as (select min(fee_start) as first_past from n where past_months > 0)
  select jsonb_build_object(
    'rows', jsonb_agg(jsonb_build_object('line', r.line, 'code', r.code, 'name', r.name, 'class_id', r.class_id,
        'class_name', r.class_name, 'class_name_bn', r.class_name_bn, 'section', r.section, 'roll', r.roll, 'phone', r.phone,
        'admitted_on', r.admitted_on, 'fee_start', r.fee_start, 'monthly_fee', r.monthly_amount::numeric(12,2)::text,
        'per_month', r.per_month::numeric(12,2)::text, 'previous_balance', r.previous_balance::numeric(12,2)::text,
        'existing', r.existing_id is not null and r.error is null, 'months_now', r.months_now, 'charges', r.charges::text,
        'past_months', r.past_months, 'past_total', r.past_total::text, 'error', r.error) order by r.line),
    'count', count(*),
    'new', count(*) filter (where r.error is null and r.existing_id is null),
    'existing', count(*) filter (where r.error is null and r.existing_id is not null),
    'errors', count(*) filter (where r.error is not null),
    'charges', (select coalesce(sum(charges), 0)::numeric(14,2)::text from n),
    'opening', (select coalesce(sum(previous_balance), 0)::numeric(14,2)::text from n),
    'total', (select (coalesce(sum(charges), 0) + coalesce(sum(previous_balance), 0))::numeric(14,2)::text from n),
    'past_rows', (select count(*) from n where past_months > 0),
    'past_total', (select coalesce(sum(past_total), 0)::numeric(14,2)::text from n),
    'past_from', (select first_past from pm),
    'past_to', case when (select first_past from pm) is not null then (_this_month() - interval '1 month')::date end,
    'this_month', _this_month())
  into v from r;
  return v;
end $$;
revoke all on function preview_student_import(jsonb) from public, anon;
grant execute on function preview_student_import(jsonb) to authenticated;

-- One transaction: all rows are checked again; any error refuses the batch (rows_invalid); the total (charges +
-- previous balances of the NEW rows) must equal the preview's (preview_changed); months before the current month need
-- p_past_ok (past_not_confirmed). p_request_id is the import batch id (kept on each admission row of the class history).
create function import_students(p_rows jsonb, p_note text, p_expected_total numeric, p_past_ok boolean, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_inst uuid := _my_inst_or_forbid(); v_note text := _text(p_note, 3, 300, 'note'); v_done jsonb; v_month date := _this_month();
  r record; v_total numeric(14,2); v_new int; v_skip int; v_charges numeric(14,2); v_opening numeric(14,2); v_next int;
  v_result jsonb; w record; v_obl int; v_expect int;
begin
  if p_request_id is null then raise exception 'invalid_request'; end if;
  select result into v_done from bulk_requests where id = p_request_id and institution_id = v_inst and kind = 'student_import';
  if found then return v_done; end if;
  -- One import (or previous-balance writer) per institution at a time; payments are not blocked (024's lock order).
  perform 1 from institutions where id = v_inst for no key update;
  select result into v_done from bulk_requests where id = p_request_id and institution_id = v_inst and kind = 'student_import';
  if found then return v_done; end if;

  drop table if exists _imp;
  create temp table _imp on commit drop as select * from _import_rows(v_inst, p_rows);
  if exists (select 1 from _imp where error is not null) then raise exception 'rows_invalid'; end if;
  select count(*) filter (where existing_id is null), count(*) filter (where existing_id is not null),
         coalesce(sum(charges) filter (where existing_id is null), 0), coalesce(sum(previous_balance) filter (where existing_id is null), 0)
    into v_new, v_skip, v_charges, v_opening from _imp;
  v_total := v_charges + v_opening;
  if p_expected_total is null or p_expected_total <> v_total then raise exception 'preview_changed'; end if;
  if exists (select 1 from _imp where existing_id is null and past_months > 0) and not coalesce(p_past_ok, false) then
    raise exception 'past_not_confirmed';
  end if;

  -- Automatic codes for rows without one: IMP-0001, IMP-0002 … after the highest IMP-number already used.
  select coalesce(max(substring(x from '^IMP-(\d{1,9})$')::bigint), 0)::int into v_next
    from (select student_code as x from students where institution_id = v_inst and student_code ~* '^IMP-\d{1,9}$'
          union all select code from _imp where code ~* '^IMP-\d{1,9}$') c;

  -- Set-based from here (a loop of 500 single inserts measured ≈ 2 s on Postgres): one statement per table.
  drop table if exists _imc;
  create temp table _imc on commit drop as
    select i.*, gen_random_uuid() as sid,
           coalesce(i.code, 'IMP-' || lpad((v_next + row_number() over (partition by i.code is null order by i.line))::text, 4, '0')) as scode
      from _imp i where i.existing_id is null;
  -- Same lock as create_student, taken in code order (no deadlock between two imports), then one check for all codes.
  perform pg_advisory_xact_lock(hashtext('student_code:' || v_inst::text || lower(scode))) from (select scode from _imc order by lower(scode)) c;
  if exists (select 1 from _imc c join students s on s.institution_id = v_inst and lower(s.student_code) = lower(c.scode)) then
    raise exception 'duplicate_student_code';
  end if;

  insert into students (id, institution_id, student_code, full_name, class_id, section, roll, guardian_phone, admitted_on)
  select sid, v_inst, scode, name, class_id, section, roll, phone, admitted_on from _imc order by line;
  insert into student_class_history (institution_id, student_id, to_class_id, kind, effective_month, batch_id, changed_by)
  select v_inst, sid, class_id, 'admission', fee_start, p_request_id, auth.uid() from _imc;
  insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month)
  select v_inst, c.sid, cf.fee_type_id, coalesce(c.monthly_amount, cf.amount), c.fee_start
    from _imc c join class_fees cf on cf.class_id = c.class_id and cf.institution_id = v_inst
    join fee_types ft on ft.id = cf.fee_type_id and ft.is_active and ft.frequency = 'monthly' and not ft.admission_only;
  -- The months up to now: _generate's rule (monthly, start … current month; active student of an active institution),
  -- for these students only.
  insert into fee_obligations (institution_id, assignment_id, student_id, period, amount_due)
  select fa.institution_id, fa.id, fa.student_id, gs::date, fa.amount
    from _imc c join fee_assignments fa on fa.student_id = c.sid
    join institutions i on i.id = fa.institution_id and i.status = 'active'
    cross join lateral generate_series(fa.start_month, v_month, interval '1 month') gs
   where fa.start_month <= v_month
  on conflict (assignment_id, period) do nothing;
  get diagnostics v_obl = row_count;
  select coalesce(sum(n.k * c.months_now), 0)::int into v_expect
    from _imc c cross join lateral (select count(*) as k from fee_assignments fa where fa.student_id = c.sid) n;
  if v_obl <> v_expect or (select coalesce(sum(o.amount_due), 0) from fee_obligations o join _imc c on c.sid = o.student_id) <> v_charges then
    raise exception 'preview_changed';
  end if;
  -- Previous balance: 024's single writer (system category, the month before every charge), one per student.
  for r in select sid, previous_balance from _imc where previous_balance is not null order by sid loop
    w := _opening_balance(v_inst, r.sid, r.previous_balance, v_note);
  end loop;
  -- One audit row per student (like a single admission), then one for the batch.
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  select auth.uid(), v_inst, 'student_create', 'student', c.sid::text, jsonb_strip_nulls(jsonb_build_object('name', c.name,
      'student_code', c.scode, 'class', c.class_name, 'admitted_on', c.admitted_on, 'fees_from', c.fee_start, 'fees', f.fees,
      'existing', true, 'months', case when c.fee_start < v_month then c.months_now end,
      'total', case when c.fee_start < v_month then c.charges end,
      'previous_balance', c.previous_balance::numeric(12,2), 'import', p_request_id))
    from _imc c cross join lateral (
      select coalesce(jsonb_object_agg(ft.name, fa.amount order by ft.name), '{}') as fees
        from fee_assignments fa join fee_types ft on ft.id = fa.fee_type_id
       where fa.student_id = c.sid and ft.frequency <> 'opening_balance') f
   order by c.line;
  drop table _imc;

  v_result := jsonb_build_object('created', v_new, 'skipped', v_skip, 'charges', v_charges::text, 'opening', v_opening::text,
    'total', v_total::text, 'batch', p_request_id);
  insert into bulk_requests (id, institution_id, kind, result, created_by) values (p_request_id, v_inst, 'student_import', v_result, auth.uid());
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_inst, 'student_import', 'student', null,
          jsonb_build_object('created', v_new, 'skipped', v_skip, 'charges', v_charges, 'opening', v_opening, 'note', v_note,
            'request', p_request_id));
  drop table _imp;
  return v_result;
end $$;
revoke all on function import_students(jsonb, text, numeric, boolean, uuid) from public, anon;
grant execute on function import_students(jsonb, text, numeric, boolean, uuid) to authenticated;

do $$ declare f text; begin
  foreach f in array array[
    'preview_admission(uuid, date, date, jsonb, boolean, boolean)',
    'create_student(text, text, uuid, text, int, text, text, text, date, boolean, jsonb, date, numeric, boolean)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
