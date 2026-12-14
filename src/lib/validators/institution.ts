import { z } from "zod";

const opt = (s: z.ZodString) => s.optional().or(z.literal("")).transform((v) => (v ? v : undefined));

/** Institution profile. Code is set once (immutable in the DB). Name, code and address are required. */
export const institutionSchema = z.object({
  name: z.string().trim().min(3, "নাম কমপক্ষে ৩ অক্ষর").max(120),
  code: z.string().trim().toUpperCase().regex(/^[A-Z]{2,5}-\d{3}$/, "কোড যেমন DMC-001"),
  address: z.string().trim().min(3, "ঠিকানা দিন").max(200),
  nameBn: opt(z.string().trim().max(120)),
  phone: opt(z.string().trim().regex(/^\+?[0-9][0-9 -]{5,19}$/, "সঠিক ফোন নম্বর দিন")),
  eiin: opt(z.string().trim().regex(/^\d{6}$/, "EIIN ৬ অঙ্কের")),
  boardCollegeCode: opt(z.string().trim().regex(/^\d{3,8}$/, "বোর্ড কোড শুধু সংখ্যা")),
  establishedYear: z.union([z.literal(""), z.undefined(), z.coerce.number().int().min(1800, "সাল ঠিক নয়").max(2100, "সাল ঠিক নয়")])
    .transform((v) => (v === "" || v === undefined ? undefined : v)),
});

export const inviteAdminSchema = z.object({
  institutionId: z.string().uuid(),
  fullName: z.string().trim().min(2, "নাম দিন").max(100),
  email: z.string().trim().email("সঠিক ইমেইল দিন"),
});
