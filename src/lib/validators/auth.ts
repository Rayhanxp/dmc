import { z } from "zod";

// Messages are i18n keys (see src/i18n/zod.ts), translated where the error is shown.
// 6g: one box takes the admin ID (A00101 / S01) or, during the transition, an email. The server decides which.
export const loginSchema = z.object({
  login: z.string().trim().min(1, "validation.loginRequired").max(254, "validation.tooLong"),
  password: z.string().min(1, "validation.currentRequired").max(200, "validation.tooLong"),
});
