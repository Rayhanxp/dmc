import { z } from "zod";
import { moneyText } from "@/lib/validators/classes";
import { PAYMENT_METHODS } from "@/lib/payment-methods";

// Income & expenses (5.4, migration 027) and the remittance submit. Messages are i18n keys (src/i18n/zod.ts). The
// database checks every rule again (who may record what, paid_by, the cap, reason length): these only put the message
// next to the field first.

const uuid = z.string().uuid("validation.invalid");
const opt = (s: z.ZodString) => s.optional().or(z.literal("")).transform((v) => (v ? v : undefined));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date");

export const ENTRY_KINDS = ["expense", "income"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];
export const PAID_BY = ["institution", "headquarters"] as const;
export type PaidBy = (typeof PAID_BY)[number];

/** One expense or other-income entry. `inst` only for the Super Admin's head-office expense. */
export const entrySchema = z.object({
  kind: z.enum(ENTRY_KINDS, { message: "validation.invalid" }),
  categoryId: z.string().uuid("validation.pickEntryCategory"),
  amount: moneyText,
  date,
  method: z.enum(PAYMENT_METHODS, { message: "validation.method" }).optional().or(z.literal("")).transform((v) => (v ? v : undefined)),
  note: opt(z.string().trim().max(200, "validation.tooLong")),
  requestId: uuid,
  inst: uuid.optional(),
});

export const voidEntrySchema = z.object({
  kind: z.enum(ENTRY_KINDS, { message: "validation.invalid" }),
  id: uuid,
  reason: z.string().trim().min(10, "validation.voidReason").max(300, "validation.voidReason"),
  inst: uuid.optional(),
});

export const categorySchema = z.object({
  kind: z.enum(ENTRY_KINDS, { message: "validation.invalid" }),
  name: z.string().trim().min(2, "validation.categoryName").max(60, "validation.tooLong"),
  inst: uuid.optional(),
});

export const categoryActiveSchema = z.object({ id: uuid, active: z.boolean(), inst: uuid.optional() });

/** Payment to the owner (submit_remittance, 011/018b): amount ≤ Available − Pending, checked again in SQL. */
export const remitSchema = z.object({
  amount: moneyText,
  method: z.enum(PAYMENT_METHODS, { message: "validation.method" }),
  reference: opt(z.string().trim().max(60, "validation.reference")),
  paidOn: date,
  // 6f: which month's income this is for (YYYY-MM). Required; not after the month it was paid in (checked in SQL too).
  forMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "validation.forMonth"),
  note: opt(z.string().trim().max(300, "validation.tooLong")),
  requestId: uuid,
}).refine((v) => v.forMonth <= v.paidOn.slice(0, 7), { path: ["forMonth"], message: "validation.forMonthLater" });
