import { z } from "zod";

// Messages are i18n keys (src/i18n/zod.ts translates them).
const opt = (s: z.ZodString) => s.optional().or(z.literal("")).transform((v) => (v ? v : undefined));

/** Institution profile. Code is set once (immutable in the DB). Name, code and address are required. */
export const institutionSchema = z.object({
  name: z.string().trim().min(3, "validation.nameMin").max(120, "validation.tooLong"),
  code: z.string().trim().toUpperCase().regex(/^[A-Z]{2,5}-\d{3}$/, "validation.institutionCode"),
  address: z.string().trim().min(3, "validation.addressRequired").max(200, "validation.tooLong"),
  nameBn: opt(z.string().trim().max(120, "validation.tooLong")),
  phone: opt(z.string().trim().regex(/^\+?[0-9][0-9 -]{5,19}$/, "validation.phone")),
  eiin: opt(z.string().trim().regex(/^\d{6}$/, "validation.eiin")),
  boardCollegeCode: opt(z.string().trim().regex(/^\d{3,8}$/, "validation.boardCode")),
  establishedYear: z.union([z.literal(""), z.undefined(), z.coerce.number().int("validation.year").min(1800, "validation.year").max(2100, "validation.year")])
    .transform((v) => (v === "" || v === undefined ? undefined : v)),
});

export const inviteAdminSchema = z.object({
  institutionId: z.string().uuid("validation.invalid"),
  fullName: z.string().trim().min(2, "validation.fullName").max(100, "validation.tooLong"),
  email: z.string().trim().toLowerCase().email("validation.email"),
});

export const adminTargetSchema = z.object({ userId: z.string().uuid("validation.invalid") });

/** Activate / deactivate. The reason is optional and kept on the institution and in the audit log. */
export const institutionStatusSchema = z.object({
  id: z.string().uuid("validation.invalid"),
  status: z.enum(["active", "inactive"]),
  reason: opt(z.string().trim().max(300, "validation.tooLong")),
});
