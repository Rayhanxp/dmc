-- From the Phase 8 EXPLAIN review (60k obligations / 30k payments): per-student lookups seq-scanned.
create index if not exists fee_obligations_student_period_idx on fee_obligations (student_id, period);
create index if not exists audit_logs_inst_created_idx on audit_logs (institution_id, created_at desc);
create index if not exists remittance_status_submitted_idx on remittance_submissions (status, submitted_at desc);
