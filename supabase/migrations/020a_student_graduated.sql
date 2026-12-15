-- 020a: new student status 'graduated' (plan D1: finished the last year; future fees stop, old dues stay).
--
-- ┌──────────────────────────────────────────────────────────────────────────────────────────┐
-- │ RUN THIS FILE ALONE — as its own run in the SQL Editor, then run 020b in a NEW run.      │
-- │ Postgres cannot use a new enum value in the same transaction that added it.              │
-- └──────────────────────────────────────────────────────────────────────────────────────────┘
alter type student_status add value if not exists 'graduated';
