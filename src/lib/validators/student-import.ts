import { z } from "zod";
import { MAX_ROWS } from "@/lib/student-import-csv";

// Existing-students import (migration 028; 035). Messages are i18n keys (src/i18n/zod.ts). Rows are only size-checked
// here: SQL checks every rule and flags each row (preview), then checks them all again on confirm.

const cell = (max: number) => z.string().max(max).optional();
export const importRowSchema = z.object({
  name: z.string().max(200).default(""), class: z.string().max(120).default(""), father_name: cell(200), mother_name: cell(200),
  student_phone: cell(40), phone: cell(40), admitted_on: cell(40), fee_start: z.string().max(40).default(""), monthly_fee: cell(30), previous_balance: cell(30),
  code: cell(60),
});
export const importRowsSchema = z.array(importRowSchema).min(1, "validation.pickOne").max(MAX_ROWS, "validation.tooManyRows");
export const importConfirmSchema = z.object({
  rows: importRowsSchema,
  note: z.string().trim().min(3, "validation.note").max(300, "validation.note"),
  /** The preview's total (may be 0: e.g. every fee starts next month). SQL refuses a different one. */
  total: z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, "validation.amount"),
  pastOk: z.boolean(),
  requestId: z.string().uuid("validation.invalid"),
});
