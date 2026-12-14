-- Dashboard statistics (security_invoker: the caller's RLS applies) + explicit service_role grants.
create view v_institution_stats with (security_invoker = true) as
select i.id as institution_id,
  (select count(*) from students s where s.institution_id = i.id)::int as students_total,
  (select count(*) from students s where s.institution_id = i.id and s.status = 'active')::int as students_active,
  (select coalesce(sum(d.outstanding), 0) from v_student_dues d where d.institution_id = i.id)::numeric(14,2) as outstanding_dues,
  (select count(*) from v_student_dues d where d.institution_id = i.id and d.outstanding > 0)::int as students_owing,
  (select coalesce(sum(o.amount_due), 0) from fee_obligations o
     where o.institution_id = i.id and o.period = date_trunc('month', now() at time zone 'Asia/Dhaka')::date)::numeric(14,2) as billed_this_month,
  (select coalesce(sum(p.amount), 0) from payments p
     where p.institution_id = i.id and p.status = 'confirmed'
       and date_trunc('month', p.paid_at at time zone 'Asia/Dhaka') = date_trunc('month', now() at time zone 'Asia/Dhaka'))::numeric(14,2) as month_collection,
  (select coalesce(sum(p.amount), 0) from payments p
     where p.institution_id = i.id and p.status = 'confirmed'
       and (p.paid_at at time zone 'Asia/Dhaka')::date = (now() at time zone 'Asia/Dhaka')::date)::numeric(14,2) as today_collection,
  (select count(*) from payments p
     where p.institution_id = i.id and p.status = 'confirmed'
       and (p.paid_at at time zone 'Asia/Dhaka')::date = (now() at time zone 'Asia/Dhaka')::date)::int as today_payments
from institutions i;

revoke all on v_institution_stats from anon, authenticated;
grant select on v_institution_stats to authenticated;

-- Supabase's server role (service key): used only by the admin-invite action and the seed script.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema public to service_role;
    grant all on all tables in schema public to service_role;
    grant all on all sequences in schema public to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
