// i18n guards (run: npm run test:unit). Fails when the two catalogs drift apart.
//  1. bn.json and en.json have exactly the same keys (no missing or extra translations).
//  2. Each message uses the same ICU placeholders ({name}, {count}…) in both languages.
//  3. No empty messages.
// Also: date formatting (Latin digits, Asia/Dhaka) and the comment stripper used by scripts/check-i18n.mjs.
import { readFileSync } from "node:fs";
import { formatDate, formatDateTime, formatMonth, institutionName } from "../src/i18n/format.ts";
import { stripComments } from "../scripts/check-i18n.mjs";

const load = (l) => JSON.parse(readFileSync(new URL(`../src/i18n/messages/${l}.json`, import.meta.url), "utf8"));
const flat = (o, p = "", acc = {}) => {
  for (const [k, v] of Object.entries(o)) {
    const key = p ? `${p}.${k}` : k;
    if (v && typeof v === "object") flat(v, key, acc); else acc[key] = v;
  }
  return acc;
};
// Top-level argument names only ({name}, {count, plural, …}); nested plural branches are text, not args.
const args = (msg) => {
  const out = new Set(); let depth = 0;
  for (let i = 0; i < msg.length; i++) {
    if (msg[i] === "{") { if (depth === 0) { const m = /^\{\s*(\w+)/.exec(msg.slice(i)); if (m) out.add(m[1]); } depth++; }
    else if (msg[i] === "}") depth--;
  }
  return [...out].sort().join(",");
};

let failed = 0, passed = 0;
const check = (ok, label) => { if (ok) passed++; else { failed++; console.log("FAIL", label); } };

const bn = flat(load("bn")), en = flat(load("en"));
for (const k of Object.keys(bn)) check(k in en, `en.json is missing "${k}"`);
for (const k of Object.keys(en)) check(k in bn, `bn.json is missing "${k}"`);
for (const k of Object.keys(bn)) if (k in en) {
  check(args(bn[k]) === args(en[k]), `placeholders differ for "${k}": bn {${args(bn[k])}} vs en {${args(en[k])}}`);
  check(typeof bn[k] === "string" && bn[k].trim() !== "", `bn "${k}" is empty`);
  check(typeof en[k] === "string" && en[k].trim() !== "", `en "${k}" is empty`);
}
check(!/[ঀ-৿]/.test(Object.values(en).join(" ").replace(/বাংলা/g, "")), "en.json contains Bengali text (only the language name 'বাংলা' is allowed)");

// Latin digits only (CLAUDE.md rule 11): no Bengali numerals typed into bn.json.
for (const [k, v] of Object.entries(bn)) check(!/[\u09E6-\u09EF]/.test(v), `bn "${k}" uses Bengali digits; write Latin digits`);

// Digits: a plural "#" is formatted with the bn locale's numerals (৪২), breaking the Latin-digit rule.
// Pass numbers as plain arguments ({days}) instead; those print as given.
for (const [k, v] of Object.entries({ ...bn, ...en })) check(!/#/.test(v), `"${k}" uses "#" (renders Bengali digits in bn) — use a plain {arg}`);

// Dates: Latin digits in both languages, Dhaka day boundary (18:30 UTC = 00:30 next day in Dhaka).
const d = "2026-12-14T18:30:00Z";
const cases = [
  [formatDate(d, "bn"), "15 ডিসেম্বর, 2026"], [formatDate(d, "en"), "15 Dec 2026"],
  [formatDateTime(d, "bn"), "15 ডিসেম্বর, 2026 · 00:30"], [formatDateTime(d, "en"), "15 Dec 2026, 00:30"],
  [formatMonth("2026-03-01", "en"), "Mar 2026"],
  [institutionName({ name: "Dhaka Management College", name_bn: "ঢাকা ম্যানেজমেন্ট কলেজ" }, "bn"), "ঢাকা ম্যানেজমেন্ট কলেজ"],
  [institutionName({ name: "Dhaka Management College", name_bn: "ঢাকা ম্যানেজমেন্ট কলেজ" }, "en"), "Dhaka Management College"],
  [institutionName({ name: "Dhaka Management College", name_bn: "  " }, "bn"), "Dhaka Management College"],
  [institutionName({ name: "Dhaka Management College", name_bn: null }, "bn"), "Dhaka Management College"],
];
for (const [got, want] of cases) check(got === want, `format: "${got}" ≠ "${want}"`);
check(!/[০-৯]/.test(formatDateTime(d, "bn") + formatMonth("2026-03-01", "bn")), "Bengali dates must use Latin digits");

// Comment stripper: comments go, strings (including "//" inside them) stay.
const src = 'const a = "https://x"; // বাংলা মন্তব্য\n/* ব্লক */ const b = `x // y`; const c = \'ঠিক\';';
const s = stripComments(src);
check(s.includes('"https://x"') && s.includes("`x // y`") && s.includes("'ঠিক'"), "stripComments keeps strings");
check(!s.includes("মন্তব্য") && !s.includes("ব্লক"), "stripComments removes comments");

console.log(failed ? `i18n: ${failed} failed, ${passed} passed` : `i18n: ${passed} passed (${Object.keys(bn).length} keys in both languages)`);
if (failed) process.exit(1);
