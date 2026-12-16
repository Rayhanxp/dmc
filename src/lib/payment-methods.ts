// Payment methods offered when collecting a fee (023). Kept apart from the Zod schema so the client form does not ship Zod.
// The database enum also has "other" (older payments only).
export const PAYMENT_METHODS = ["cash", "bkash", "nagad", "bank"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number] | "other";
