-- 022a: one new billing kind for "Previous balance" (dues from before Kosh, plan: docs/plans/phase-5-3-collect.md §1, PR 5.2c).
--
-- RUN THIS FILE ALONE, before 022b. Postgres cannot use a new enum value in the same transaction that adds it.
-- Nothing else changes here. Rollback: an enum value cannot be dropped; unused, it is harmless (no fee category can be
-- created with it except by add_opening_balance in 022b).
alter type fee_frequency add value if not exists 'opening_balance';
