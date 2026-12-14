-- Phase 1: identity, tenancy, RLS helpers
create extension if not exists pgcrypto;

create type user_role as enum ('super_admin', 'institution_admin');
create type institution_status as enum ('active', 'inactive');

create table institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique,
  location text,
  status institution_status not null default 'active',
  created_at timestamptz not null default now()
);

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role user_role not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Multiple admins per institution are allowed; a user belongs to at most one institution.
create table institution_admins (
  user_id uuid primary key references profiles(id) on delete cascade,
  institution_id uuid not null references institutions(id),
  created_at timestamptz not null default now()
);
create index on institution_admins (institution_id);

create table audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references profiles(id),
  institution_id uuid references institutions(id),
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb,
  created_at timestamptz not null default now()
);

-- Helpers (SECURITY DEFINER so policies never recurse into RLS)
create or replace function is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'super_admin' and is_active);
$$;

create or replace function my_institution_id() returns uuid
language sql stable security definer set search_path = public as $$
  select ia.institution_id
  from institution_admins ia
  join profiles p on p.id = ia.user_id and p.is_active and p.role = 'institution_admin'
  join institutions i on i.id = ia.institution_id and i.status = 'active'
  where ia.user_id = auth.uid();
$$;

alter table institutions enable row level security;
alter table profiles enable row level security;
alter table institution_admins enable row level security;
alter table audit_logs enable row level security;

revoke all on institutions, profiles, institution_admins, audit_logs from anon, authenticated;
grant select on institutions, profiles, institution_admins, audit_logs to authenticated;
grant insert, update on institutions to authenticated;   -- super admin only via policy
grant execute on function is_super_admin(), my_institution_id() to authenticated;

-- institutions
create policy inst_select on institutions for select to authenticated
  using (is_super_admin() or id = my_institution_id());
create policy inst_insert on institutions for insert to authenticated with check (is_super_admin());
create policy inst_update on institutions for update to authenticated
  using (is_super_admin()) with check (is_super_admin());

-- profiles: read own, super admin reads all. No client UPDATE grant (role cannot be self-changed).
create policy prof_select on profiles for select to authenticated
  using (id = auth.uid() or is_super_admin());

create policy ia_select on institution_admins for select to authenticated
  using (user_id = auth.uid() or is_super_admin());

-- audit logs: super admin reads all, admin reads own institution. Insert only via SECURITY DEFINER functions.
create policy audit_select on audit_logs for select to authenticated
  using (is_super_admin() or institution_id = my_institution_id());
