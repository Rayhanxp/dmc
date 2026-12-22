import { z } from "zod";

// Messages are i18n keys (src/i18n/zod.ts translates them).
const opt = (s: z.ZodString) => s.optional().or(z.literal("")).transform((v) => (v ? v : undefined));

/** Institution profile. Code is set once (immutable in the DB). Name, code and address are required. */
export const institutionSchema = z.object({
  name: z.string().trim().min(3, "validation.nameMin").max(120, "validation.tooLong"),
  code: z.string().trim().toUpperCase().regex(/^[A-Z]{2,5}-\d{3}$/, "validation.institutionCode")
    // 035: the number becomes the first two digits of every student ID (01–99).
    .refine((c) => { const n = Number(c.slice(-3)); return n >= 1 && n <= 99; }, "validation.institutionCodeNumber"),
  address: z.string().trim().min(3, "validation.addressRequired").max(200, "validation.tooLong"),
  nameBn: opt(z.string().trim().max(120, "validation.tooLong")),
  phone: opt(z.string().trim().regex(/^\+?[0-9][0-9 -]{5,19}$/, "validation.phone")),
  eiin: opt(z.string().trim().regex(/^\d{6}$/, "validation.eiin")),
  boardCollegeCode: opt(z.string().trim().regex(/^\d{3,8}$/, "validation.boardCode")),
  establishedYear: z.union([z.literal(""), z.undefined(), z.coerce.number().int("validation.year").min(1800, "validation.year").max(2100, "validation.year")])
    .transform((v) => (v === "" || v === undefined ? undefined : v)),
});

/** 6g: an admin signs in with an ID; the email is an optional contact address (empty → a hidden synthetic one).
 *  The synthetic domain (SYNTHETIC_EMAIL_DOMAIN in src/lib/login-id.ts, kept equal by tests/login-id.test.mjs) cannot be typed in. */
const contactEmailField = z.string().trim().toLowerCase().max(200, "validation.tooLong")
  .refine((v) => v === "" || (z.string().email().safeParse(v).success && !v.endsWith("@admin.cms.invalid")), "validation.email")
  .transform((v) => v || undefined);

export const inviteAdminSchema = z.object({
  institutionId: z.string().uuid("validation.invalid"),
  fullName: z.string().trim().min(2, "validation.fullName").max(100, "validation.tooLong"),
  email: contactEmailField,
});

export const adminTargetSchema = z.object({ userId: z.string().uuid("validation.invalid") });

/** Activate / deactivate. The reason is optional and kept on the institution and in the audit log. */
export const institutionStatusSchema = z.object({
  id: z.string().uuid("validation.invalid"),
  status: z.enum(["active", "inactive"]),
  reason: opt(z.string().trim().max(300, "validation.tooLong")),
});

/** Invite from Admin management (6b): an Institution Admin (needs an institution) or a Super Admin (needs the second
 *  confirmation, because that person will see everything of every institution). */
export const inviteAnyAdminSchema = z.object({
  role: z.enum(["institution_admin", "super_admin"], { message: "validation.pickRole" }),
  institutionId: z.string().uuid().optional().or(z.literal("")).transform((v) => v || undefined),
  fullName: z.string().trim().min(2, "validation.fullName").max(100, "validation.tooLong"),
  email: contactEmailField,
  // The form always sends this hidden field ("" until the second confirmation): "" must mean "not confirmed", not
  // "invalid" (before 6g every Institution Admin invite from Admin management failed with "Invalid input").
  confirmSuper: z.enum(["1", ""]).optional(),
}).superRefine((v, ctx) => {
  if (v.role === "institution_admin" && !v.institutionId) ctx.addIssue({ code: "custom", path: ["institutionId"], message: "validation.pickInstitution" });
  if (v.role === "super_admin" && v.confirmSuper !== "1") ctx.addIssue({ code: "custom", path: ["confirmSuper"], message: "validation.confirmSuper" });
});

/** Deactivate / reactivate an admin (set_admin_active). Reason optional, ≤ 200, kept on the profile and in the audit log. */
export const adminActiveSchema = z.object({
  userId: z.string().uuid("validation.invalid"),
  active: z.boolean(),
  reason: opt(z.string().trim().max(200, "validation.tooLong")),
});

/** Edit an institution's info (033 update_institution_info, Super Admin only): the Add form without the code, which
 *  never changes. Code, status and logo have their own paths. */
export const institutionInfoSchema = institutionSchema.omit({ code: true }).extend({ id: z.string().uuid("validation.invalid") });
