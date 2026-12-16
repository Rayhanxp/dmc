// Unit test for src/lib/amount-words.ts (receipt "In words", English only; Bangladeshi crore / lakh grouping).
import { amountInWords } from "../src/lib/amount-words.ts";

const cases = [
  ["3500.00", "Three thousand five hundred taka only"],
  ["125000.50", "One lakh twenty-five thousand taka and fifty paisa only"],
  ["10000000", "One crore taka only"],
  ["0.75", "Zero taka and seventy-five paisa only"],
  ["1", "One taka only"],
  ["15", "Fifteen taka only"],
  ["100", "One hundred taka only"],
  ["101", "One hundred one taka only"],
  ["1500.05", "One thousand five hundred taka and five paisa only"],
  ["99999", "Ninety-nine thousand nine hundred ninety-nine taka only"],
  ["100000", "One lakh taka only"],
  ["9999999.99", "Ninety-nine lakh ninety-nine thousand nine hundred ninety-nine taka and ninety-nine paisa only"],
  ["2345678901", "Two hundred thirty-four crore fifty-six lakh seventy-eight thousand nine hundred one taka only"],
  ["7300.00", "Seven thousand three hundred taka only"],
];
let pass = 0, fail = 0;
for (const [v, want] of cases) {
  const got = amountInWords(v);
  if (got === want) pass++; else { fail++; console.log(`FAIL ${v}: ${got}`); }
}
for (const bad of ["-1", "abc", null]) {
  try { amountInWords(bad); fail++; console.log(`FAIL ${bad} should throw`); } catch { pass++; }
}
console.log(`amount-words: ${pass} passed${fail ? `, ${fail} failed` : ""}`);
process.exit(fail ? 1 : 0);
