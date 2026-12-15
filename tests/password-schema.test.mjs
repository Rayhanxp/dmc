// Unit tests for src/lib/validators/password.ts — the schemas carry i18n keys, never sentences.
import { changePasswordSchema, newPasswordSchema } from "../src/lib/validators/password.ts";
import { reverseSubmissionSchema } from "../src/lib/validators/remittance.ts";

let failed = 0, passed = 0;
const msg = (r) => (r.success ? "ok" : r.error.issues[0].message);
const eq = (got, want, label) => { if (got === want) passed++; else { failed++; console.log("FAIL", label, "got", got, "want", want); } };

eq(msg(newPasswordSchema.safeParse({ password: "abcd1234", confirm: "abcd1234" })), "ok", "8 chars + match");
eq(msg(newPasswordSchema.safeParse({ password: "abc123", confirm: "abc123" })), "validation.passwordMin", "too short");
eq(msg(newPasswordSchema.safeParse({ password: "x".repeat(73), confirm: "x".repeat(73) })), "validation.passwordMax", "over 72 (bcrypt limit)");
eq(msg(newPasswordSchema.safeParse({ password: "abcd1234", confirm: "abcd1235" })), "validation.passwordMismatch", "mismatch");
eq(msg(newPasswordSchema.safeParse({ password: "অআইঈউঊঋএ", confirm: "অআইঈউঊঋএ" })), "ok", "Bengali characters allowed");
eq(msg(changePasswordSchema.safeParse({ current: "", password: "abcd1234", confirm: "abcd1234" })), "validation.currentRequired", "current required");
eq(msg(changePasswordSchema.safeParse({ current: "abcd1234", password: "abcd1234", confirm: "abcd1234" })), "validation.passwordSame", "same as current");
eq(msg(changePasswordSchema.safeParse({ current: "old-pass1", password: "new-pass1", confirm: "new-pass1", signOutOthers: "on" })), "ok", "valid change");
const keys = [newPasswordSchema.safeParse({ password: "", confirm: "x" }), changePasswordSchema.safeParse({})].flatMap((r) => r.success ? [] : r.error.issues.map((i) => i.message));
eq(keys.every((k) => k.startsWith("validation.") || /expected/i.test(k)), true, "custom messages are keys (Zod's own type errors fall back to validation.invalid)");

// Reversal (migration 018b): reason 10–300 after trim, a typed PS number, uuid ids; messages are keys.
const U = "00000000-0000-4000-8000-000000000001";
const rev = (o) => msg(reverseSubmissionSchema.safeParse({ id: U, reason: "Money never arrived", psNo: "PS-0001", requestId: U, ...o }));
eq(rev({}), "ok", "reverse: valid");
eq(rev({ reason: "  too short  " }), "validation.reverseReason", "reverse: reason under 10 after trim");
eq(rev({ reason: "x".repeat(301) }), "validation.tooLong", "reverse: reason over 300");
eq(rev({ psNo: "   " }), "validation.psConfirm", "reverse: PS number required");
eq(rev({ requestId: "nope" }), "validation.invalid", "reverse: request id must be a uuid");

console.log(failed ? `password-schema: ${failed} failed, ${passed} passed` : `password-schema: ${passed} passed`);
if (failed) process.exit(1);
