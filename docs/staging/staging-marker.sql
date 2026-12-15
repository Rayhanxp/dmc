-- Kosh STAGING marker. Run this ONCE, in the STAGING project only (SQL Editor of "dmc-staging"), after the migrations.
-- NEVER run it in the production project. scripts/staging-seed.mjs refuses to write anything unless this row exists,
-- in addition to its other checks (KOSH_ENV=staging, project ref = STAGING_PROJECT_REF, never the production ref).
-- The schema is not exposed through the API (only "public" is), and app users cannot read or change it.
create schema if not exists kosh_meta;
revoke all on schema kosh_meta from public, anon, authenticated;
create table if not exists kosh_meta.environment (
  name text primary key check (name = 'staging'),
  created_at timestamptz not null default now()
);
revoke all on kosh_meta.environment from public, anon, authenticated;
insert into kosh_meta.environment (name) values ('staging') on conflict do nothing;
select name, created_at from kosh_meta.environment;   -- check: one row, "staging"
