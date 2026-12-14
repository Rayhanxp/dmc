#!/usr/bin/env node
// Hardcoded-string guard (CI + local). Fails when Bengali text appears in source code outside the
// message catalogs, i.e. a user-facing string that skipped t(). English literals in JSX are caught by
// ESLint (i18next/no-literal-string); this catches Bengali anywhere (actions, validators, libs, JSX).
//
// - Comments are stripped first (Bengali comments are fine); "৳" is allowed (currency sign, not language).
// - Files not yet migrated are listed in scripts/i18n-legacy-allowlist.json. The list may only shrink:
//   a listed file that is now clean (or deleted) is an error too, so it gets removed from the list.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = process.cwd();
const ALLOW_FILE = "scripts/i18n-legacy-allowlist.json";
const BENGALI = /[ঀ-৿]/;
const SKIP = [/^src\/i18n\/messages\//, /^src\/app\/dev\//, /\.dev\.tsx?$/];

/** Remove // and /* *\/ comments, keeping string and template contents (so "https://" survives). */
export function stripComments(src) {
  let out = "", i = 0, q = null;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (q) {
      out += c;
      if (c === "\\") { out += n ?? ""; i += 2; continue; }
      if (c === q) q = null;
      i++; continue;
    }
    if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? src.length : e + 2; continue; }
    if (c === '"' || c === "'" || c === "`") q = c;
    out += c; i++;
  }
  return out;
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (/\.(tsx?|mjs|js)$/.test(name)) acc.push(relative(ROOT, p).split(sep).join("/"));
  }
  return acc;
}

export function offending(file) {
  const lines = stripComments(readFileSync(file, "utf8")).split("\n");
  const hits = [];
  lines.forEach((l, i) => { if (BENGALI.test(l.replaceAll("৳", ""))) hits.push(`${file}:${i + 1}: ${l.trim().slice(0, 120)}`); });
  return hits;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("check-i18n.mjs")) {
  const allow = new Set(JSON.parse(readFileSync(ALLOW_FILE, "utf8")).files);
  const files = walk("src").filter((f) => !SKIP.some((r) => r.test(f)));
  const errors = [];
  for (const f of files) {
    const hits = offending(f);
    if (hits.length && !allow.has(f)) errors.push(...hits);
  }
  for (const f of allow) {
    if (!existsSync(f)) errors.push(`${ALLOW_FILE}: "${f}" no longer exists — remove it from the list.`);
    else if (!offending(f).length) errors.push(`${ALLOW_FILE}: "${f}" has no Bengali literals left — remove it from the list (the list only shrinks).`);
  }
  if (errors.length) {
    console.error("i18n check failed — user-facing text must come from src/i18n/messages/*.json via t():\n");
    for (const e of errors) console.error("  " + e);
    process.exit(1);
  }
  console.log(`i18n check ok — ${files.length} files scanned, ${allow.size} legacy files allowed (Phase 4/5/PDF).`);
}
