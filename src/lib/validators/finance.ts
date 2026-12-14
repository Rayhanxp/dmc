import { z } from "zod";

const amount = z.coerce.number({ message: "টাকার পরিমাণ দিন" }).positive("০-এর বেশি হতে হবে").max(100_000_000)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "সর্বোচ্চ ২ দশমিক");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "তারিখ দিন");

export const incomeSchema = z.object({
  source: z.string().trim().min(2, "উৎস লিখুন").max(80), amount, date,
  description: z.string().trim().max(200).optional(), requestId: z.string().uuid(),
});
export const expenseSchema = z.object({
  category: z.string().trim().min(2, "খাত লিখুন").max(80), amount, date,
  description: z.string().trim().max(200).optional(), requestId: z.string().uuid(),
});
export const remitSchema = z.object({
  amount, note: z.string().trim().max(300).optional(), requestId: z.string().uuid(),
});
export const voidEntrySchema = z.object({
  kind: z.enum(["income", "expense"]), id: z.string().uuid(), reason: z.string().trim().min(5, "কারণ কমপক্ষে ৫ অক্ষর").max(300),
});
export const reviewSchema = z.object({
  id: z.string().uuid(), approve: z.enum(["true", "false"]), note: z.string().trim().max(300).optional(),
});
