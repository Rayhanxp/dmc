// npm run email:templates → docs/auth-email-templates/{invite,recovery}.html + subjects.txt
// Paste them into Supabase → Authentication → Emails → Templates when SMTP is turned on.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { buildTemplate, KINDS } from "./lib/email-templates.mjs";

const load = (l) => JSON.parse(readFileSync(new URL(`../src/i18n/messages/${l}.json`, import.meta.url), "utf8"));
const bn = load("bn"), en = load("en");
const out = new URL("../docs/auth-email-templates/", import.meta.url);
mkdirSync(out, { recursive: true });
const subjects = [];
for (const kind of Object.keys(KINDS)) {
  const { subject, html } = buildTemplate(kind, bn, en);
  writeFileSync(new URL(`${kind}.html`, out), html);
  subjects.push(`${kind === "invite" ? "Invite user" : "Reset password"}: ${subject}`);
}
writeFileSync(new URL("subjects.txt", out), subjects.join("\n") + "\n");
console.log("docs/auth-email-templates written: invite.html, recovery.html, subjects.txt");
