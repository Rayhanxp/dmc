import { z } from "zod";

/** Own name (033 set_my_name): 2–100 characters after trimming and collapsing spaces, as the SQL function checks. */
export const myNameSchema = z.object({
  fullName: z.string().transform((s) => s.trim().replace(/\s+/g, " ")).pipe(z.string().min(2, "validation.fullName").max(100, "validation.tooLong")),
});
