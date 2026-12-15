-- 015: Payment submissions screen (Phase 4b). Read-only: two aggregate functions and list indexes.
-- Nothing here moves money or changes data. Both functions are SECURITY INVOKER, so RLS applies
-- (Super Admin sees every institution; an Institution Admin sees only their own).

-- Header numbers and tab counts for the submissions list, computed in the database (performance rule B2).
-- "This month" = the current calendar month in Asia/Dhaka, by review time.
create or replace function remittance_overview(p_institution uuid default null)
returns table (
  pending_count int, pending_total numeric,
  approved_month_count int, approved_month_total numeric,
  rejected_month_count int, rejected_month_total numeric,
  received_total numeric, approved_count int, rejected_count int, all_count int
)
language sql stable security invoker set search_path = public as $$
  with b as (select (date_trunc('month', now() at time zone 'Asia/Dhaka')) at time zone 'Asia/Dhaka' as month_start),
  s as (select * from remittance_submissions where p_institution is null or institution_id = p_institution)
  select
    count(*) filter (where status = 'pending')::int,
    coalesce(sum(amount) filter (where status = 'pending'), 0)::numeric(14,2),
    count(*) filter (where status = 'approved' and reviewed_at >= b.month_start)::int,
    coalesce(sum(amount) filter (where status = 'approved' and reviewed_at >= b.month_start), 0)::numeric(14,2),
    count(*) filter (where status = 'rejected' and reviewed_at >= b.month_start)::int,
    coalesce(sum(amount) filter (where status = 'rejected' and reviewed_at >= b.month_start), 0)::numeric(14,2),
    coalesce(sum(amount) filter (where status = 'approved'), 0)::numeric(14,2),
    count(*) filter (where status = 'approved')::int,
    count(*) filter (where status = 'rejected')::int,
    count(*)::int
  from s cross join b;
$$;

-- Facts for the review panel of one submission: the institution's available balance now, all-time received total,
-- how many OTHER submissions of the same institution used the same reference (any status), and who submitted it.
create or replace function remittance_review_info(p_id uuid)
returns table (available numeric, received_total numeric, reference_uses int, submitter_name text)
language sql stable security invoker set search_path = public as $$
  select
    coalesce(f.available, 0)::numeric(14,2),
    (select coalesce(sum(r.amount), 0)::numeric(14,2) from remittance_submissions r where r.status = 'approved'),
    case when s.reference is null then 0 else (
      select count(*)::int from remittance_submissions o
      where o.institution_id = s.institution_id and o.id <> s.id and o.reference is not null
        and lower(regexp_replace(o.reference, '\s', '', 'g')) = lower(regexp_replace(s.reference, '\s', '', 'g'))) end,
    p.full_name
  from remittance_submissions s
  left join v_institution_financials f on f.institution_id = s.institution_id
  left join profiles p on p.id = s.submitted_by
  where s.id = p_id;
$$;

revoke all on function remittance_overview(uuid), remittance_review_info(uuid) from public, anon;
grant execute on function remittance_overview(uuid), remittance_review_info(uuid) to authenticated;

-- List orders (performance rule B3): "All" tab sorted by time, and one institution's submissions by time.
-- (status, submitted_at desc) already exists (remittance_status_submitted_idx).
create index if not exists remittance_submitted_idx on remittance_submissions (submitted_at desc);
create index if not exists remittance_inst_submitted_idx on remittance_submissions (institution_id, submitted_at desc);
-- Settings → latest audit entries across all institutions (Super Admin), and the Audit log page (4c): newest first.
-- (institution_id, created_at desc) already exists for one institution's log.
create index if not exists audit_logs_created_idx on audit_logs (created_at desc);

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function remittance_overview(uuid), remittance_review_info(uuid) to service_role;
  end if;
end $$;
