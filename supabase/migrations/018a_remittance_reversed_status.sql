-- 018a: new remittance status 'reversed' (a mistaken approval, undone by the Super Admin).
--
-- RUN THIS FILE ALONE, and only then run 018b_remittance_reversal.sql as a separate run.
-- Postgres cannot use a new enum value inside the transaction that added it, and the Supabase SQL Editor runs
-- a whole file as one transaction — so 018b (which uses 'reversed') must start after this one has committed.
alter type remittance_status add value if not exists 'reversed';
