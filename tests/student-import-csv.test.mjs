// Unit tests for parseImportCsv (src/lib/student-import-csv.ts, PR 5.3d): header by name (en/bn), dates, months,
// Bengali digits, amounts, missing columns, the template; 6e: new columns, section / roll ignored.
import { isoDate, isoMonth, parseImportCsv, templateCsv, TEMPLATE_COLUMNS } from "../src/lib/student-import-csv.ts";

let failed = 0, passed = 0;
const eq = (got, want, label) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) passed++; else { failed++; console.log("FAIL", label, "got", g, "want", w); } };

eq(isoDate("2025-01-10"), "2025-01-10", "iso date");
eq(isoDate("10/1/2025"), "2025-01-10", "day first with slashes");
eq(isoDate("১০-০১-২০২৫"), "2025-01-10", "Bengali digits, dashes");
eq(isoDate("31.12.2024"), "2024-12-31", "dots");
eq(isoDate("yesterday"), "yesterday", "unknown text is kept for SQL to flag");
eq(isoMonth("2026-03"), "2026-03", "iso month");
eq(isoMonth("3/2026"), "2026-03", "M/YYYY");
eq(isoMonth("Mar 2026"), "2026-03", "short month name");
eq(isoMonth("january-2026"), "2026-01", "long month name");
eq(isoMonth("15/03/2026"), "2026-03", "a full date → its month");
eq(isoMonth("২০২৬-০৫"), "2026-05", "Bengali digits");

const en = parseImportCsv(`﻿${TEMPLATE_COLUMNS.join(",")}\r\nRahim Uddin,Class 10,Abdul Karim,Rokeya Begum,01812 345678,01712-345678,10/01/2025,2026-03,"1,500",৳ 2500,S-1\r\n,,,,,,,,,,\r\n`);
eq(en.missing, [], "template header: nothing missing");
eq(en.ignored, [], "template header: nothing ignored");
eq(en.rows, [{ name: "Rahim Uddin", class: "Class 10", fee_start: "2026-03", father_name: "Abdul Karim", mother_name: "Rokeya Begum",
  student_phone: "01812345678", phone: "01712345678", admitted_on: "2025-01-10", monthly_fee: "1500", previous_balance: "2500", code: "S-1" }],
  "template row, blank line dropped");

const bn = parseImportCsv("রোল;নাম;শ্রেণি;পিতার নাম;ফি শুরুর মাস;আগের বকেয়া;Remarks\n৭;করিম;দশম শ্রেণি;রহিম;05/2026;0;x");
eq(bn.rows, [{ name: "করিম", class: "দশম শ্রেণি", fee_start: "2026-05", father_name: "রহিম" }], "Bengali headers, any order, semicolons, zero balance = none");
eq(bn.unknown, ["Remarks"], "unknown columns are reported (and ignored)");
eq(bn.ignored, ["রোল"], "an old sheet's roll column is named as ignored, never sent");

const old = parseImportCsv("name,class,section,roll,guardian_phone,fee_start_month,student_code\nA B,X,A,4,01712345678,2026-05,R-4");
eq(old.ignored, ["section", "roll"], "5.3d template: section and roll ignored");
eq(old.rows, [{ name: "A B", class: "X", fee_start: "2026-05", phone: "01712345678", code: "R-4" }], "5.3d template still imports; student_code = old number");

eq(parseImportCsv("Name\tClass\tFee start month\nA B\tX\t2026-05").rows.length, 1, "tab separated (pasted from a spreadsheet)");
eq(parseImportCsv("name,class\nA,B").missing, ["fee_start"], "missing required column");
eq(parseImportCsv("Rahim,Class 10,2026-05").missing, ["name", "class", "fee_start"], "no header → every required column missing");
eq(parseImportCsv(" \n\n").empty, true, "blank input");
eq(templateCsv(), "﻿name,class,father_name,mother_name,student_phone,guardian_phone,admission_date,fee_start_month,monthly_fee,previous_balance,old_number\r\n", "template has the header only");
eq(parseImportCsv(templateCsv()).rows, [], "the template alone imports nothing");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
