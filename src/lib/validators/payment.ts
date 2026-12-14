import { z } from "zod";

export const paymentSchema = z.object({
  studentId: z.string().uuid("শিক্ষার্থী বাছাই করুন"),
  amount: z.coerce.number({ message: "টাকার পরিমাণ দিন" }).positive("০-এর বেশি হতে হবে").max(10_000_000)
    .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "সর্বোচ্চ ২ দশমিক"),
  method: z.enum(["cash", "bkash", "nagad", "bank", "other"]),
  note: z.string().trim().max(200).optional(),
  requestId: z.string().uuid(),
});
export const voidSchema = z.object({
  paymentId: z.string().uuid(),
  reason: z.string().trim().min(5, "কারণ কমপক্ষে ৫ অক্ষর").max(300),
});
