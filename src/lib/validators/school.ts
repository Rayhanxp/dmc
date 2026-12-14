import { z } from "zod";

const money = z.coerce.number({ message: "টাকার পরিমাণ দিন" }).positive("০-এর বেশি হতে হবে").max(10_000_000)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "সর্বোচ্চ ২ দশমিক");

export const classSchema = z.object({ name: z.string().trim().min(1, "ক্লাসের নাম দিন").max(60) });

export const studentSchema = z.object({
  studentCode: z.string().trim().min(2, "Student ID দিন").max(30),
  fullName: z.string().trim().min(2, "নাম দিন").max(100),
  guardianName: z.string().trim().max(100).optional(),
  guardianPhone: z.string().trim().regex(/^(\+?88)?01\d{9}$/, "সঠিক মোবাইল নম্বর দিন").optional().or(z.literal("")),
  classId: z.string().uuid().optional().or(z.literal("")),
});

export const feeTypeSchema = z.object({
  name: z.string().trim().min(2, "নাম দিন").max(60),
  frequency: z.enum(["monthly", "one_time"]),
  defaultAmount: money,
});

export const assignmentSchema = z.object({
  studentId: z.string().uuid(),
  feeTypeId: z.string().uuid(),
  amount: money,
  startMonth: z.string().regex(/^\d{4}-\d{2}$/, "মাস বাছাই করুন"),
});
