import { z } from "zod";

// Messages are i18n keys (see src/i18n/zod.ts), translated where the error is shown.
export const loginSchema = z.object({
  email: z.string().trim().email("validation.email"),
  password: z.string().min(8, "validation.passwordMin"),
});
