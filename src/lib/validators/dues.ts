import { z } from "zod";
import { moneyText } from "@/lib/validators/classes";

// Bulk dues work (migration 024). Messages are i18n keys (src/i18n/zod.ts translates them). SQL checks every rule
// again and is the only place that decides which months, students and totals are touched.

const uuid = z.string().uuid("validation.invalid");
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const month = z.string().regex(MONTH, "validation.month");
/** Upper bound of one bulk entry (SQL refuses more too). */
export const OPENING_MAX_ROWS = 500;

/** Class-wide waiver: class (+ optional section), one fee category, a month range. */
export const classWaiverSchema = z.object({
  classId: z.string().uuid("validation.pickClass"),
  section: z.string().trim().max(20, "validation.section").optional().transform((v) => v || null),
  feeTypeId: z.string().uuid("validation.pickCategory"),
  from: month,
  to: month,
});
export const classWaiverConfirmSchema = classWaiverSchema.extend({
  reason: z.string().trim().min(10, "validation.waiveReason").max(300, "validation.waiveReason"),
  total: moneyText,
  requestId: uuid,
});

/** One row of a bulk "Previous balance": student ID, amount, optional own note. Bad rows are kept and flagged by SQL. */
export const openingRowSchema = z.object({
  code: z.string().max(60).default(""),
  amount: z.string().max(30).default(""),
  note: z.string().max(400).optional(),
});
export const openingRowsSchema = z.array(openingRowSchema).min(1, "validation.pickOne").max(OPENING_MAX_ROWS, "validation.tooManyRows");
export const openingConfirmSchema = z.object({
  rows: openingRowsSchema,
  note: z.string().trim().min(3, "validation.note").max(300, "validation.note"),
  total: moneyText,
  requestId: uuid,
});
