import { z } from "zod";

// Messages are i18n keys (src/i18n/zod.ts). Same minimum as Supabase Auth → Password minimum length (8).
export const PASSWORD_MIN = 8;

export const newPasswordSchema = z.object({
  password: z.string().min(PASSWORD_MIN, "validation.passwordMin").max(72, "validation.passwordMax"),
  confirm: z.string(),
}).refine((v) => v.password === v.confirm, { message: "validation.passwordMismatch", path: ["confirm"] });

export const changePasswordSchema = z.object({
  current: z.string().min(1, "validation.currentRequired"),
  password: z.string().min(PASSWORD_MIN, "validation.passwordMin").max(72, "validation.passwordMax"),
  confirm: z.string(),
  signOutOthers: z.string().optional(),
}).refine((v) => v.password === v.confirm, { message: "validation.passwordMismatch", path: ["confirm"] })
  .refine((v) => v.password !== v.current, { message: "validation.passwordSame", path: ["password"] });

export const emailOnlySchema = z.object({ email: z.string().trim().toLowerCase().email("validation.email") });
