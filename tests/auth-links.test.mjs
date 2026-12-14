// Unit tests for src/lib/auth-links.ts (run: npm run test:unit).
import { confirmUrl, destinationFor, emailMode, isLinkType, linkErrorReason, normalizeSiteUrl } from "../src/lib/auth-links.ts";

let failed = 0, passed = 0;
const eq = (got, want, label) => { if (JSON.stringify(got) === JSON.stringify(want)) passed++; else { failed++; console.log("FAIL", label, "got", got, "want", want); } };

// Destination comes from the type only
eq(destinationFor("invite"), "/set-password", "invite → set-password");
eq(destinationFor("recovery"), "/reset-password", "recovery → reset-password");
for (const bad of ["magiclink", "signup", "email_change", "", null, undefined, "INVITE", "invite "]) eq(isLinkType(bad), false, `not a link type: ${bad}`);
eq(isLinkType("invite") && isLinkType("recovery"), true, "both link types accepted");

// Error mapping
eq(linkErrorReason({ code: "otp_expired", status: 403 }), "expired", "otp_expired → expired");
eq(linkErrorReason({ status: 429 }), "rate_limited", "429 → rate_limited");
eq(linkErrorReason({ code: "over_request_rate_limit" }), "rate_limited", "rate limit code");
eq(linkErrorReason({ code: "bad_jwt", status: 400 }), "invalid", "other → invalid");
eq(linkErrorReason(null), "invalid", "no error object → invalid");

// Site URL validation
eq(normalizeSiteUrl("https://dmc-rust.vercel.app/"), "https://dmc-rust.vercel.app", "trailing slash dropped");
eq(normalizeSiteUrl("  http://localhost:3000  "), "http://localhost:3000", "trimmed");
eq(normalizeSiteUrl("https://example.com/app//"), "https://example.com/app", "sub-path kept, slashes dropped");
for (const bad of ["", undefined, "dmc-rust.vercel.app", "ftp://x.com", "javascript:alert(1)", "https://x.com/?a=1", "https://x.com/#h", "https://u:p@x.com", "not a url"])
  eq(normalizeSiteUrl(bad), null, `rejected site URL: ${bad}`);

// Link shape
eq(confirmUrl("https://dmc-rust.vercel.app", "abc+/=", "invite"), "https://dmc-rust.vercel.app/auth/confirm?token_hash=abc%2B%2F%3D&type=invite", "confirm URL encodes the token");
const u = new URL(confirmUrl("http://localhost:3000", "h1", "recovery"));
eq([u.pathname, u.searchParams.get("token_hash"), u.searchParams.get("type")], ["/auth/confirm", "h1", "recovery"], "confirm URL round-trips");

// Email mode: anything but "smtp" is the safe default
eq(emailMode(undefined), "link", "default link");
eq(emailMode(" SMTP "), "smtp", "smtp case-insensitive");
eq(emailMode("smtpx"), "link", "unknown → link");

console.log(failed ? `auth-links: ${failed} failed, ${passed} passed` : `auth-links: ${passed} passed`);
if (failed) process.exit(1);
