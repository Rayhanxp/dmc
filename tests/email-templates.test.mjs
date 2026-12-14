// Unit tests for scripts/lib/email-templates.mjs: both languages, the right link, no leftover placeholders.
import { readFileSync } from "node:fs";
import { buildTemplate } from "../scripts/lib/email-templates.mjs";

const load = (l) => JSON.parse(readFileSync(new URL(`../src/i18n/messages/${l}.json`, import.meta.url), "utf8"));
const bn = load("bn"), en = load("en");
let failed = 0, passed = 0;
const ok = (c, label) => { if (c) passed++; else { failed++; console.log("FAIL", label); } };

for (const [kind, msg, type] of [["invite", "invite", "invite"], ["recovery", "reset", "recovery"]]) {
  const { subject, html } = buildTemplate(kind, bn, en);
  ok(subject.includes(bn.email[msg].subject) && subject.includes(en.email[msg].subject), `${kind}: subject has both languages`);
  ok(html.includes(bn.email[msg].heading) && html.includes(en.email[msg].heading), `${kind}: body has both languages`);
  ok(html.includes(`{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=${type}`), `${kind}: link goes to /auth/confirm with type=${type}`);
  ok(!html.includes("{{ .ConfirmationURL }}"), `${kind}: Supabase's own link is not used`);
  ok(!/\{(hours|name|email)\}/.test(html), `${kind}: no unfilled {placeholders}`);
  ok(html.includes("24"), `${kind}: expiry hours filled in`);
  ok(html.includes('lang="bn"') && html.includes('lang="en"'), `${kind}: lang attributes for screen readers`);
}
const evil = { email: { invite: { subject: "s", heading: "<script>x</script>", body: "b", button: "go", expiry: "{hours}", ignore: "i" } } };
ok(!buildTemplate("invite", evil, evil).html.includes("<script>"), "message text is HTML-escaped");
let threw = false; try { buildTemplate("magic", bn, en); } catch { threw = true; }
ok(threw, "unknown kind throws");

console.log(failed ? `email-templates: ${failed} failed, ${passed} passed` : `email-templates: ${passed} passed`);
if (failed) process.exit(1);
