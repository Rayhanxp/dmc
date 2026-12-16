-- 025: remove the class-wide waiver (PR 5.3b-fix). Developer decision after 5.3b: not needed now.
--      Kept: the single waiver (waive_obligation, 022b) and the bulk "Previous balance" (024).
--
-- Run after 024. Nothing here needs to run alone. Safe to run again (drop … if exists). 024 is not edited.
--
-- Dropped: the preview and confirm functions, and the helpers only they used.
-- Not touched, on purpose:
--   * fee_waivers rows a class waiver already wrote stay (records are never deleted); they read like single waivers.
--   * audit_logs rows 'class_fee_waive' stay, and the app keeps their label.
--   * bulk_requests keeps 'class_waive' in its kind check: past rows may use it, and the bulk previous balance still
--     uses the table ('opening_bulk'). Nothing can write 'class_waive' any more (only waive_class did).

drop function if exists waive_class(uuid, text, uuid, date, date, text, numeric, uuid);
drop function if exists preview_class_waiver(uuid, text, uuid, date, date);
drop function if exists _class_waiver_rows(uuid, uuid, text, uuid, date, date);
drop function if exists _class_waiver_args(uuid, uuid, uuid, date, date);
drop function if exists _lock_student_dues(uuid, uuid);   -- used only by waive_class
