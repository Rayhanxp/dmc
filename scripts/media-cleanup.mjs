// Orphaned media files: pictures in the private `media` bucket that no row points to any more (migration 030).
// They can appear when an upload succeeded but the save did not (browser closed, network cut between the two
// steps), or when deleting an old file failed after a replace. The app never shows them; they only use space.
//
//   Dry run (default, deletes nothing; also prints the bucket's real usage):
//     node --env-file=.env.local scripts/media-cleanup.mjs
//   Delete the orphans it listed:
//     node --env-file=.env.local scripts/media-cleanup.mjs --confirm
//
// Needs SUPABASE_SERVICE_ROLE_KEY (server only; it is read here, on your own computer, and never sent anywhere but
// your Supabase project). Files younger than 1 hour are never touched (an upload may be finishing right now).
// Only names under students/, logos/ and avatars/ are considered. Nothing in the database is changed, and no
// referenced file is ever deleted: the list of referenced paths is read first, in full, before anything is removed.
import { createClient } from "@supabase/supabase-js";

const confirm = process.argv.includes("--confirm");
const die = (m) => { console.error(m); process.exit(1); };
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
if (!url || !key) die("Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (run with --env-file=.env.local).");
const sb = createClient(url, key, { auth: { persistSession: false } });
const BUCKET = "media", MIN_AGE_MS = 60 * 60 * 1000, PAGE = 1000;
console.log(`Project: ${new URL(url).host}   mode: ${confirm ? "DELETE orphans" : "dry run (nothing is deleted)"}`);

// 1. Every path the database references (paged; fails loudly instead of guessing).
const referenced = new Set();
for (const [table, cols] of [["students", ["photo_path", "photo_thumb_path"]], ["institutions", ["logo_path", "logo_pdf_path"]],
  ["profiles", ["avatar_path", "avatar_thumb_path"]]]) {
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb.from(table).select(cols.join(", ")).or(cols.map((c) => `${c}.not.is.null`).join(","))
      .order("id").range(from, from + PAGE - 1);
    if (error) die(`${table}: ${error.message} (is migration 030 applied?)`);
    for (const r of data) for (const c of cols) if (r[c]) referenced.add(r[c]);
    if (data.length < PAGE) break;
  }
}

// 2. Every file in the bucket: students/<inst>/<student>/file, logos/<inst>/file, avatars/<user>/file.
async function list(prefix) {
  const out = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await sb.storage.from(BUCKET).list(prefix, { limit: PAGE, offset, sortBy: { column: "name", order: "asc" } });
    if (error) die(`list ${prefix}: ${error.message}`);
    out.push(...data);
    if (data.length < PAGE) break;
  }
  return out;
}
const isFolder = (e) => e.id === null; // Storage lists folders as entries without an id
async function walk(prefix, depth) {
  const files = [];
  for (const e of await list(prefix)) {
    const path = `${prefix}/${e.name}`;
    if (isFolder(e)) { if (depth > 0) files.push(...await walk(path, depth - 1)); }
    else files.push({ path, size: Number(e.metadata?.size ?? 0), created: Date.parse(e.created_at) });
  }
  return files;
}
const files = [...await walk("students", 2), ...await walk("logos", 1), ...await walk("avatars", 1)];

// 3. Usage (the real numbers for docs/plans/phase-5-media.md) and the orphans.
const kb = (b) => `${(b / 1024).toFixed(1)} KB`, mb = (b) => `${(b / 1024 / 1024).toFixed(2)} MB`;
const groups = {};
for (const f of files) { const g = (groups[f.path.split("/")[0]] ??= { n: 0, bytes: 0 }); g.n++; g.bytes += f.size; }
const total = files.reduce((s, f) => s + f.size, 0);
console.log(`\nBucket "${BUCKET}": ${files.length} files, ${mb(total)}`);
for (const [g, v] of Object.entries(groups)) console.log(`  ${g.padEnd(9)} ${String(v.n).padStart(6)} files  ${mb(v.bytes).padStart(10)}  (avg ${kb(v.bytes / v.n)})`);
console.log(`  referenced paths in the database: ${referenced.size}`);

const now = Date.now();
const orphans = files.filter((f) => !referenced.has(f.path));
const young = orphans.filter((f) => !(now - f.created >= MIN_AGE_MS));
const old = orphans.filter((f) => now - f.created >= MIN_AGE_MS);
const missing = [...referenced].filter((p) => !files.some((f) => f.path === p));
console.log(`\nOrphans older than 1 hour: ${old.length} (${kb(old.reduce((s, f) => s + f.size, 0))})   younger, left alone: ${young.length}`);
for (const f of old.slice(0, 50)) console.log(`  ${f.path}  ${kb(f.size)}  ${new Date(f.created).toISOString()}`);
if (old.length > 50) console.log(`  … and ${old.length - 50} more`);
// Reported, never "fixed" here (rule 7): a row pointing at a file that is gone shows initials in the app.
if (missing.length) { console.log(`\nWARNING: ${missing.length} referenced path(s) have no file:`); for (const p of missing.slice(0, 20)) console.log(`  ${p}`); }

if (!confirm) { console.log(old.length ? "\nDry run: nothing deleted. Re-run with --confirm to delete the orphans above." : "\nNothing to clean."); process.exit(0); }
let removed = 0;
for (let i = 0; i < old.length; i += 100) {
  const batch = old.slice(i, i + 100).map((f) => f.path);
  const { data, error } = await sb.storage.from(BUCKET).remove(batch);
  if (error) die(`remove failed after ${removed}: ${error.message}`);
  removed += data.length;
}
console.log(`\nDeleted ${removed} orphaned file(s).`);
