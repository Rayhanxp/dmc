import { z } from "zod";
import { moneyText } from "@/lib/validators/classes";

// Fee collection (migration 023). Messages are i18n keys (src/i18n/zod.ts translates them). The database checks every
// rule again and decides the allocation; these only put the message next to the field first.

import { PAYMENT_METHODS } from "@/lib/payment-methods";
export { PAYMENT_METHODS, type PaymentMethod } from "@/lib/payment-methods";

const uuid = z.string().uuid("validation.invalid");
const opt = (s: z.ZodString) => s.optional().or(z.literal("")).transform((v) => (v ? v : undefined));

export const paymentSchema = z.object({
  studentId: uuid,
  amount: moneyText,
  method: z.enum(PAYMENT_METHODS, { message: "validation.method" }),
  reference: opt(z.string().trim().max(60, "validation.reference")),
  note: opt(z.string().trim().max(300, "validation.tooLong")),
  requestId: uuid,
  /** The months/fees ticked; absent = everything owed (oldest first). */
  obligations: z.array(uuid).min(1, "validation.pickItems").max(500).optional(),
  allowRepeat: z.boolean().optional(),
});

export const voidSchema = z.object({
  id: uuid,
  reason: z.string().trim().min(10, "validation.voidReason").max(300, "validation.voidReason"),
});
