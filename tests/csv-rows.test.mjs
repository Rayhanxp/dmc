// Unit tests for parseOpeningCsv (src/lib/csv-rows.ts, PR 5.3b): separators, quotes, header detection, amounts.
import { parseOpeningCsv } from "../src/lib/csv-rows.ts";

let failed = 0, passed = 0;
const eq = (got, want, label) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) passed++; else { failed++; console.log("FAIL", label, "got", g, "want", w); } };

eq(parseOpeningCsv("S-1,1500\nS-2,200.50,Old ledger"), { rows: [{ code: "S-1", amount: "1500" }, { code: "S-2", amount: "200.50", note: "Old ledger" }], header: false }, "plain rows");
eq(parseOpeningCsv("﻿Student ID,Amount,Note\r\nS-1,\"1,500\",\"খাতা থেকে, ২০২৫\"\r\n").rows, [{ code: "S-1", amount: "1500", note: "খাতা থেকে, ২০২৫" }], "BOM, header, quoted comma, Bengali");
eq(parseOpeningCsv("code;amount\nS-1;৳ 700").rows, [{ code: "S-1", amount: "700" }], "semicolon and taka sign");
eq(parseOpeningCsv("S-1\t300\tnote a").rows, [{ code: "S-1", amount: "300", note: "note a" }], "tab separated (pasted from a spreadsheet)");
eq(parseOpeningCsv("S-1,abc").rows, [{ code: "S-1", amount: "abc" }], "a bad amount is kept for SQL to flag");
eq(parseOpeningCsv("\n\n  \n"), { rows: [], header: false }, "blank input");
eq(parseOpeningCsv('S-1,10,"He said ""hi"""').rows[0].note, 'He said "hi"', "escaped quotes");
eq(parseOpeningCsv("S-1,10,a,b").rows[0].note, "a, b", "extra cells join into the note");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
