import { z } from "zod";
import { toPaisa } from "@/lib/money";
import { LEVELS } from "@/components/school/class-name";

// Settings → Fee categories / Classes (migration 019). Messages are i18n keys (src/i18n/zod.ts translates them).
// The database checks every rule again; these give the admin a message next to the field first.

const MAX_PAISA = 1_000_000_000n; // ৳ 1,00,00,000 — same cap as the SQL functions

/** A money amount typed as text: > 0, at most 2 decimals, at most ৳ 1 crore. Never parsed as a float. */
export const moneyText = z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, "validation.amount")
  .refine((v) => { const p = toPaisa(v); return p !== null && p > 0n && p <= MAX_PAISA; }, "validation.amount");

const opt = (s: z.ZodString) => s.optional().or(z.literal("")).transform((v) => (v ? v : undefined));

export { LEVELS };
export const FREQUENCIES = ["monthly", "one_time"] as const;

export const feeTypeSchema = z.object({
  id: z.string().uuid("validation.invalid").optional(),
  name: z.string().trim().min(2, "validation.categoryName").max(60, "validation.tooLong"),
  nameBn: opt(z.string().trim().max(60, "validation.tooLong")),
  frequency: z.enum(FREQUENCIES, { message: "validation.invalid" }),
  amount: moneyText,
  /** Charged only at admission (021); only for one-time categories (the database checks it too). */
  admissionOnly: z.boolean().optional().default(false),
}).refine((v) => !v.admissionOnly || v.frequency === "one_time", { message: "validation.admissionOnlyOneTime", path: ["admissionOnly"] });

/** "Add from template": the picked templates, each with the default amount the admin typed. */
export const feeTemplateSchema = z.object({
  items: z.array(z.object({ key: z.string().regex(/^[a-z0-9_]{2,40}$/, "validation.invalid"), amount: moneyText }))
    .min(1, "validation.pickOne").max(20, "validation.invalid")
    .refine((x) => new Set(x.map((i) => i.key)).size === x.length, "validation.invalid"),
});

/** Charge a one-time fee to a whole class (021 charge_class_fee). `amount` empty = the class / category default. */
export const chargeClassSchema = z.object({
  classId: z.string().uuid("validation.pickClass"),
  section: opt(z.string().trim().max(20, "validation.tooLong")),
  feeTypeId: z.string().uuid("validation.pickCategory"),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "validation.invalid"),
  amount: z.union([z.literal(""), z.undefined(), moneyText]).transform((v) => (v ? v : undefined)),
  confirm: z.boolean(),
});

export const classSchema = z.object({
  id: z.string().uuid("validation.invalid").optional(),
  name: z.string().trim().min(1, "validation.className").max(60, "validation.tooLong"),
  nameBn: opt(z.string().trim().max(60, "validation.tooLong")),
  level: z.union([z.enum(LEVELS), z.literal("")]).optional().transform((v) => (v ? v : undefined)),
  sortOrder: z.union([z.literal(""), z.undefined(), z.coerce.number().int("validation.sortOrder").min(0, "validation.sortOrder").max(999, "validation.sortOrder")])
    .transform((v) => (v === "" || v === undefined ? undefined : v)),
});

export const classFeesSchema = z.object({
  classId: z.string().uuid("validation.invalid"),
  fees: z.array(z.object({ feeTypeId: z.string().uuid("validation.invalid"), amount: moneyText })).max(50, "validation.invalid")
    .refine((f) => new Set(f.map((x) => x.feeTypeId)).size === f.length, "validation.invalid"),
});

export const templateSchema = z.object({
  keys: z.array(z.string().regex(/^[a-z0-9_]{2,30}$/, "validation.invalid")).min(1, "validation.pickOne").max(20, "validation.invalid"),
});

export const toggleSchema = z.object({ id: z.string().uuid("validation.invalid"), on: z.boolean() });
