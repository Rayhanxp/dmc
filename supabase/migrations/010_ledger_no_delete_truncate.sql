-- 010: Close the DELETE/TRUNCATE hole on ledger tables (audit finding).
-- 009 (and Supabase's default privileges) give service_role ALL on every table, including DELETE and TRUNCATE.
-- Row triggers already block DELETE, but TRUNCATE does not fire row triggers. Fix both layers:
--   1. revoke DELETE and TRUNCATE on ledger tables from every API role;
--   2. a BEFORE TRUNCATE statement trigger so even a privileged session cannot wipe a ledger table;
--   3. audit_logs becomes append-only (it had no guard trigger at all).

do $$
declare t text;
  ledger text[] := array['payments','payment_allocations','fee_obligations','other_incomes','expenses',
                         'remittance_submissions','remittance_approvals','audit_logs','receipt_counters'];
begin
  foreach t in array ledger loop
    execute format('revoke delete, truncate on %I from public', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke delete, truncate on %I from anon', t); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke delete, truncate on %I from authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('revoke delete, truncate on %I from service_role', t); end if;
  end loop;
end $$;

create or replace function block_truncate() returns trigger language plpgsql as $$
begin
  raise exception '% cannot be truncated: ledger data is permanent', tg_table_name;
end $$;

do $$
declare t text;
begin
  foreach t in array array['payments','payment_allocations','fee_obligations','other_incomes','expenses',
                           'remittance_submissions','remittance_approvals','audit_logs','receipt_counters'] loop
    execute format('drop trigger if exists %I on %I', t || '_no_truncate', t);
    execute format('create trigger %I before truncate on %I for each statement execute function block_truncate()', t || '_no_truncate', t);
  end loop;
end $$;

-- audit_logs: append-only
create or replace function audit_guard() returns trigger language plpgsql as $$
begin
  raise exception 'audit log rows are immutable';
end $$;
drop trigger if exists audit_logs_guard on audit_logs;
create trigger audit_logs_guard before update or delete on audit_logs for each row execute function audit_guard();

revoke all on function block_truncate(), audit_guard() from public;
