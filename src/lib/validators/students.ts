import { z } from "zod";
import { moneyText } from "@/lib/validators/classes";

// Students (migration 020). Messages are i18n keys (src/i18n/zod.ts translates them).
// The database checks every rule again (and is the only place that decides months); these put the message next
// to the field first.

const uuid = z.string().uuid("validation.invalid");
const opt = (s: z.ZodString) => s.optional().or(z.literal("")).transform((v) => (v ? v : undefined));
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const BD_PHONE = /^(\+?88)?01[3-9]\d{8}$/;
export const STUDENT_STATUSES = ["active", "inactive", "graduated"] as const;
export type StudentStatus = (typeof STUDENT_STATUSES)[number];

const profile = {
  code: z.string().trim().min(1, "validation.studentCode").max(30, "validation.studentCode"),
  name: z.string().trim().min(2, "validation.studentName").max(100, "validation.studentName"),
  section: opt(z.string().trim().max(20, "validation.section")),
  roll: z.string().trim().regex(/^\d{0,5}$/, "validation.roll").optional()
    .transform((v) => (v ? Number(v) : undefined)).refine((v) => v === undefined || (v >= 1 && v <= 99999), "validation.roll"),
  guardianName: opt(z.string().trim().max(100, "validation.tooLong")),
  guardianPhone: z.string().trim().transform((v) => v.replace(/[\s\-()]/g, ""))
    .refine((v) => v === "" || BD_PHONE.test(v), "validation.phone").optional().transform((v) => (v ? v : undefined)),
  address: opt(z.string().trim().max(200, "validation.tooLong")),
  admittedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date"),
};

export const newStudentSchema = z.object({
  ...profile,
  classId: opt(z.string().uuid("validation.invalid")),
  /** First fee month (YYYY-MM): the admission month by default, never before it, at most next month (022b). */
  feesFrom: z.string().regex(MONTH, "validation.month"),
  /** When fees start in a past month: the total the admin confirmed in the preview (SQL refuses a different plan). */
  backfillTotal: moneyText.optional(),
  /** Existing student (already paid admission/registration): no admission-only fee, fees from this month (028). */
  existing: z.boolean().optional(),
  fees: z.array(z.object({ feeTypeId: uuid, amount: moneyText })).max(50)
    .refine((a) => new Set(a.map((f) => f.feeTypeId)).size === a.length, "validation.invalid"),
});

export const editStudentSchema = z.object({ id: uuid, ...profile });

export const statusSchema = z.object({
  id: uuid,
  status: z.enum(STUDENT_STATUSES),
  reason: opt(z.string().trim().max(300, "validation.reason")),
});

export const classChangeSchema = z.object({
  id: uuid,
  classId: uuid,
  reason: opt(z.string().trim().max(300, "validation.reason")),
});

export const studentFeeSchema = z.object({
  id: uuid,
  feeTypeId: uuid,
  /** Empty = stop (monthly) or cancel (one-time). */
  amount: moneyText.optional().or(z.literal("")).transform((v) => (v ? v : undefined)),
  /** One-time fees: the month it is due (YYYY-MM). */
  month: opt(z.string().regex(MONTH, "validation.month")),
});

/** Create past months of one category from `month` (022b backfill_fee); `total` is the confirmed preview's total. */
export const backfillSchema = z.object({
  id: uuid,
  feeTypeId: uuid,
  month: z.string().regex(MONTH, "validation.month"),
  total: moneyText.optional(),
});

/** One "Previous balance" for a student whose month history is unknown (022b add_opening_balance). */
export const openingBalanceSchema = z.object({
  id: uuid,
  amount: moneyText,
  note: z.string().trim().min(3, "validation.note").max(300, "validation.note"),
});

/** Waive what is still unpaid on one month/item (022b waive_obligation); reason ≥ 10 characters. */
export const waiveSchema = z.object({
  id: uuid,
  obligationId: uuid,
  reason: z.string().trim().min(10, "validation.waiveReason").max(300, "validation.waiveReason"),
});
