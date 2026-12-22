// Unit tests for src/lib/login-id.ts and the 6g schemas: the typed login is normalized exactly like the database
// (_login_key in 037), and the hidden synthetic email is never treated as a contact address.
import { SYNTHETIC_EMAIL_DOMAIN, contactEmail, isEmailLogin, isLoginId, isSyntheticEmail, newSyntheticEmail, normalizeLogin, whoLabel } from "../src/lib/login-id.ts";
import { loginSchema } from "../src/lib/validators/auth.ts";
import { inviteAdminSchema, inviteAnyAdminSchema } from "../src/lib/validators/institution.ts";

let failed = 0, passed = 0;
const eq = (got, want, label) => { if (JSON.stringify(got) === JSON.stringify(want)) passed++; else { failed++; console.log("FAIL", label, "got", got, "want", want); } };
const msg = (r) => (r.success ? "ok" : r.error.issues[0].message);

eq(normalizeLogin(" a00101 "), "A00101", "ID: trim + upper case");
eq(normalizeLogin("a00 101"), "A00101", "ID: inner spaces removed");
eq(normalizeLogin("s01"), "S01", "Super Admin ID");
eq(normalizeLogin(" Kamal@Example.COM "), "kamal@example.com", "email: trim + lower case");
eq(isEmailLogin("a@b.c"), true, "email path"); eq(isEmailLogin("A00101"), false, "ID path");
eq(isLoginId("A00101"), true, "A + 5 digits"); eq(isLoginId("S01"), true, "S + 2 digits");
eq(isLoginId("A0101"), false, "4 digits refused"); eq(isLoginId("01262778"), false, "an 8-digit student ID is never an admin ID");
eq(isLoginId("a00101"), false, "lower case is not stored form");

const syn = newSyntheticEmail(new Uint8Array([0, 1, 2, 250, 4, 5, 6, 7]));
eq(syn, "u-000102fa04050607@admin.cms.invalid", "synthetic email: random hex on the reserved .invalid domain");
eq(isSyntheticEmail(syn), true, "recognized"); eq(isSyntheticEmail("U-1@ADMIN.CMS.INVALID"), true, "any case");
eq(isSyntheticEmail("kamal@example.com"), false, "a real email is not synthetic");
eq(contactEmail(syn), null, "synthetic → no contact email"); eq(contactEmail("k@x.com"), "k@x.com", "real email kept");
eq(contactEmail(undefined), null, "none");
eq(whoLabel({ loginId: "A00101", email: "k@x.com" }), "A00101 · k@x.com", "who: ID + contact");
eq(whoLabel({ loginId: "A00101", email: syn }), "A00101", "who: synthetic email hidden");
eq(whoLabel({ loginId: null, email: "k@x.com" }), "k@x.com", "who: before 037");

eq(msg(loginSchema.safeParse({ login: "A00101", password: "x" })), "ok", "login: any password length reaches the server (no hint)");
eq(msg(loginSchema.safeParse({ login: "  ", password: "abcd1234" })), "validation.loginRequired", "login: empty ID");
eq(msg(loginSchema.safeParse({ login: "A00101", password: "" })), "validation.currentRequired", "login: empty password");
eq(msg(loginSchema.safeParse({ login: "x".repeat(255), password: "abcd1234" })), "validation.tooLong", "login: over 254");

const inst = "00000000-0000-4000-8000-000000000001";
let r = inviteAdminSchema.safeParse({ institutionId: inst, fullName: "Kamal Hossain", email: "" });
eq([msg(r), r.data?.email], ["ok", undefined], "invite: email optional (empty → none)");
r = inviteAdminSchema.safeParse({ institutionId: inst, fullName: "Kamal Hossain", email: " K@X.com " });
eq([msg(r), r.data?.email], ["ok", "k@x.com"], "invite: contact email normalized");
eq(msg(inviteAdminSchema.safeParse({ institutionId: inst, fullName: "Kamal Hossain", email: "not-an-email" })), "validation.email", "invite: bad email");
eq(msg(inviteAdminSchema.safeParse({ institutionId: inst, fullName: "Kamal Hossain", email: "u-1@admin.cms.invalid" })), "validation.email",
  "invite: the synthetic domain cannot be typed in");
r = inviteAnyAdminSchema.safeParse({ role: "super_admin", fullName: "Second Owner", email: "", confirmSuper: "1" });
eq([msg(r), r.data?.email], ["ok", undefined], "invite Super Admin without email");

eq(SYNTHETIC_EMAIL_DOMAIN, "admin.cms.invalid", "the validator's inline domain matches SYNTHETIC_EMAIL_DOMAIN");
// Regression (found by the real sign-in test): the hidden confirmSuper field arrives as "" for every Institution Admin.
r = inviteAnyAdminSchema.safeParse({ role: "institution_admin", institutionId: inst, fullName: "Kamal Hossain", email: "", confirmSuper: "" });
eq(msg(r), "ok", "invite Institution Admin with the form's empty confirmSuper");
eq(msg(inviteAnyAdminSchema.safeParse({ role: "super_admin", fullName: "Second Owner", email: "", confirmSuper: "" })), "validation.confirmSuper",
  "a Super Admin still needs the second confirmation");
console.log(`login-id: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
