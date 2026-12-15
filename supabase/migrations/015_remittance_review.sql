-- 015: Super Admin "Payment submissions" screen (+ one audit_logs index for Settings) — paginated list, tab counts / KPIs and the review panel's
-- figures, all computed in the database (performance budget B1–B4). Read-only: no table, no write path,
-- no data change. Approve / reject still go through review_remittance() (005), unchanged.
-- security invoker everywhere: the caller's RLS applies (an Institution Admin only ever sees their own rows).
-- "This month" = the current Asia/Dhaka calendar month, by review time.

-- Indexes for the list's filters and sorts (status + submitted_at, institution + status already exist).
create index if not exists remittance_inst_submitted_idx on remittance_submissions (institution_id, submitted_at desc);
create index if not exists remittance_period_idx on remittance_submissions (period);
create index if not exists remittance_status_reviewed_idx on remittance_submissions (status, reviewed_at);
-- Settings → latest audit entries across all institutions (Super Admin): newest first without a full scan.
create index if not exists audit_logs_created_idx on audit_logs (created_at desc);

-- Shared filter: institution, accounting month, free text (PS number or reference, case-insensitive, literal).
create function _remittance_match(r remittance_submissions, p_institution uuid, p_period date, p_q text)
returns boolean language sql immutable set search_path = public as $$
  select (p_institution is null or r.institution_id = p_institution)
     and (p_period is null or r.period = p_period)
     and (coalesce(trim(p_q), '') = ''
          or position(lower(trim(p_q)) in lower(r.ps_no)) > 0
          or position(lower(regexp_replace(trim(p_q), '\s', '', 'g')) in lower(regexp_replace(coalesce(r.reference, ''), '\s', '', 'g'))) > 0);
$$;
revoke all on function _remittance_match(remittance_submissions, uuid, date, text) from public, anon;
grant execute on function _remittance_match(remittance_submissions, uuid, date, text) to authenticated;

-- KPIs (never filtered) + tab counts (with the current filters).
create function remittance_summary(p_institution uuid default null, p_period date default null, p_q text default null)
returns table (pending_total numeric, pending_count int, approved_month_total numeric, approved_month_count int,
               rejected_month_total numeric, rejected_month_count int, received_total numeric,
               tab_pending int, tab_approved int, tab_rejected int, tab_all int)
language sql stable security invoker set search_path = public as $$
  with b as (
    select date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka' as m0,
           (date_trunc('month', now() at time zone 'Asia/Dhaka') + interval '1 month') at time zone 'Asia/Dhaka' as m1
  )
  select
    coalesce(sum(r.amount) filter (where r.status = 'pending'), 0)::numeric(14,2),
    (count(*) filter (where r.status = 'pending'))::int,
    coalesce(sum(r.amount) filter (where r.status = 'approved' and r.reviewed_at >= b.m0 and r.reviewed_at < b.m1), 0)::numeric(14,2),
    (count(*) filter (where r.status = 'approved' and r.reviewed_at >= b.m0 and r.reviewed_at < b.m1))::int,
    coalesce(sum(r.amount) filter (where r.status = 'rejected' and r.reviewed_at >= b.m0 and r.reviewed_at < b.m1), 0)::numeric(14,2),
    (count(*) filter (where r.status = 'rejected' and r.reviewed_at >= b.m0 and r.reviewed_at < b.m1))::int,
    coalesce(sum(r.amount) filter (where r.status = 'approved'), 0)::numeric(14,2),
    (count(*) filter (where r.status = 'pending' and _remittance_match(r, p_institution, p_period, p_q)))::int,
    (count(*) filter (where r.status = 'approved' and _remittance_match(r, p_institution, p_period, p_q)))::int,
    (count(*) filter (where r.status = 'rejected' and _remittance_match(r, p_institution, p_period, p_q)))::int,
    (count(*) filter (where _remittance_match(r, p_institution, p_period, p_q)))::int
  from b left join remittance_submissions r on true
  group by b.m0, b.m1;
$$;
revoke all on function remittance_summary(uuid, date, text) from public, anon;
grant execute on function remittance_summary(uuid, date, text) to authenticated;

-- One page of submissions. p_status null = all. Pending: oldest first (review queue); others: newest first.
-- p_limit is capped at 1000 (the screen asks for 25; the export reads batches of 1000). total_count = rows matching the filters (for "Showing 1–25 of N").
create function remittance_list(p_status remittance_status default null, p_institution uuid default null,
  p_period date default null, p_q text default null, p_limit int default 25, p_offset int default 0)
returns table (id uuid, ps_no text, institution_id uuid, institution_name text, institution_name_bn text, institution_code text,
               amount numeric, period date, method payment_method, paid_on date, reference text, note text,
               status remittance_status, submitted_at timestamptz, reviewed_at timestamptz, review_note text, total_count int)
language sql stable security invoker set search_path = public as $$
  select r.id, r.ps_no, r.institution_id, i.name, i.name_bn, i.code, r.amount, r.period, r.method, r.paid_on, r.reference, r.note,
         r.status, r.submitted_at, r.reviewed_at, r.review_note, (count(*) over ())::int
  from remittance_submissions r
  join institutions i on i.id = r.institution_id
  where (p_status is null or r.status = p_status) and _remittance_match(r, p_institution, p_period, p_q)
  order by case when p_status = 'pending' then r.submitted_at end asc,
           r.submitted_at desc, r.id
  limit least(greatest(coalesce(p_limit, 25), 1), 1000) offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function remittance_list(remittance_status, uuid, date, text, int, int) from public, anon;
grant execute on function remittance_list(remittance_status, uuid, date, text, int, int) to authenticated;

-- Review panel / approve dialog: the institution's balance now and after approval, the platform's received
-- total now and after, and the automatic checks. Null row when the submission is not visible.
create function remittance_review_context(p_id uuid)
returns table (available numeric, available_after numeric, received_total numeric, received_after numeric,
               within_balance boolean, reference_reuse_count int, submitted_by_name text)
language sql stable security invoker set search_path = public as $$
  with s as (select * from remittance_submissions where id = p_id),
  f as (select v.available from v_institution_financials v join s on v.institution_id = s.institution_id),
  t as (select coalesce(sum(amount), 0) as total from remittance_submissions where status = 'approved')
  select f.available::numeric(14,2), (f.available - s.amount)::numeric(14,2),
         t.total::numeric(14,2), (t.total + s.amount)::numeric(14,2),
         s.amount <= f.available,
         (select count(*) from remittance_submissions o
           where o.institution_id = s.institution_id and o.id <> s.id and o.reference is not null and s.reference is not null
             and lower(regexp_replace(o.reference, '\s', '', 'g')) = lower(regexp_replace(s.reference, '\s', '', 'g')))::int,
         (select p.full_name from profiles p where p.id = s.submitted_by)
  from s cross join f cross join t;
$$;
revoke all on function remittance_review_context(uuid) from public, anon;
grant execute on function remittance_review_context(uuid) to authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function remittance_summary(uuid, date, text), remittance_list(remittance_status, uuid, date, text, int, int),
      remittance_review_context(uuid), _remittance_match(remittance_submissions, uuid, date, text) to service_role;
  end if;
end $$;
