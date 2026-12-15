import { z } from "zod";

// Messages are i18n keys (src/i18n/zod.ts translates them).
/** Approve or reject one submission. A rejection needs a reason the institution will see (3–300 characters). */
export const reviewSubmissionSchema = z.object({
  id: z.string().uuid("validation.invalid"),
  approve: z.boolean(),
  note: z.string().trim().max(300, "validation.tooLong").optional(),
}).refine((v) => v.approve || (v.note ?? "").length >= 3, { message: "validation.rejectReason", path: ["note"] });
