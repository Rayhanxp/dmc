import { z } from "zod";

// Messages are i18n keys (src/i18n/zod.ts translates them).
/** Approve or reject one submission. A rejection needs a reason the institution will see (3–300 characters). */
export const reviewSubmissionSchema = z.object({
  id: z.string().uuid("validation.invalid"),
  approve: z.boolean(),
  note: z.string().trim().max(300, "validation.tooLong").optional(),
}).refine((v) => v.approve || (v.note ?? "").length >= 3, { message: "validation.rejectReason", path: ["note"] });

/** Reverse one approved submission (migration 018b). The reason (10–300 characters) is kept and the institution sees it;
 *  the PS number is typed by the Super Admin as a confirmation; the request id makes a retried click safe. */
export const reverseSubmissionSchema = z.object({
  id: z.string().uuid("validation.invalid"),
  reason: z.string().trim().min(10, "validation.reverseReason").max(300, "validation.tooLong"),
  psNo: z.string().trim().min(1, "validation.psConfirm").max(40, "validation.tooLong"),
  requestId: z.string().uuid("validation.invalid"),
});
