import { z } from "zod";

export const institutionSchema = z.object({
  name: z.string().trim().min(3, "নাম কমপক্ষে ৩ অক্ষর").max(120),
  code: z.string().trim().toUpperCase().regex(/^[A-Z]{2,5}-\d{3}$/, "কোড যেমন DMC-001"),
  location: z.string().trim().max(120).optional(),
});

export const inviteAdminSchema = z.object({
  institutionId: z.string().uuid(),
  fullName: z.string().trim().min(2, "নাম দিন").max(100),
  email: z.string().trim().email("সঠিক ইমেইল দিন"),
});
