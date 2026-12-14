-- Phase 3: classes, students, fee types, fee assignments (tenant-scoped, no hard delete)
create type fee_frequency as enum ('monthly', 'one_time');
create type student_status as enum ('active', 'inactive');

create table classes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id),
  name text not null,
  created_at timestamptz not null default now(),
  unique (institution_id, name),
  unique (id, institution_id)
);

create table students (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id),
  student_code text not null,
  full_name text not null,
  guardian_name text,
  guardian_phone text,
  class_id uuid,
  status student_status not null default 'active',
  admitted_on date not null default (now() at time zone 'Asia/Dhaka')::date,
  created_at timestamptz not null default now(),
  unique (institution_id, student_code),
  unique (id, institution_id),
  foreign key (class_id, institution_id) references classes (id, institution_id)
);
create index on students (institution_id, status);

create table fee_types (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id),
  name text not null,
  frequency fee_frequency not null,
  default_amount numeric(12,2) not null check (default_amount > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (institution_id, name),
  unique (id, institution_id)
);

create table fee_assignments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id),
  student_id uuid not null,
  fee_type_id uuid not null,
  amount numeric(12,2) not null check (amount > 0),
  start_month date not null check (start_month = date_trunc('month', start_month)::date),
  end_month date check (end_month is null or end_month >= start_month),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (student_id, fee_type_id, start_month),
  foreign key (student_id, institution_id) references students (id, institution_id),
  foreign key (fee_type_id, institution_id) references fee_types (id, institution_id)
);
create index on fee_assignments (institution_id, is_active);

do $$ declare t text; begin
  foreach t in array array['classes','students','fee_types','fee_assignments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('grant select, insert, update on %I to authenticated', t);
    execute format('create policy %I on %I for select to authenticated using (is_super_admin() or institution_id = my_institution_id())', t||'_sel', t);
    execute format('create policy %I on %I for insert to authenticated with check (institution_id = my_institution_id())', t||'_ins', t);
    execute format('create policy %I on %I for update to authenticated using (institution_id = my_institution_id()) with check (institution_id = my_institution_id())', t||'_upd', t);
  end loop;
end $$;
-- No DELETE grant anywhere: records are deactivated, never removed.
