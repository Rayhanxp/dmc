// Unit test for src/lib/money.ts (run: npm run test:unit). Node strips the TypeScript types itself.
import { formatBDT, formatBDTFixed, formatBDTShort } from "../src/lib/money.ts";

const full = [
  ["1245000", "৳ 12,45,000"], ["1500.5", "৳ 1,500.50"], ["1500.50", "৳ 1,500.50"], [0, "৳ 0"], ["-500", "−৳ 500"],
  ["999.995", "৳ 1,000"], ["123456789012345.67", "৳ 12,34,56,78,90,12,345.67"], [1500.5, "৳ 1,500.50"], ["0.1", "৳ 0.10"],
  [null, "৳ —"], ["abc", "৳ —"], ["100", "৳ 100"], ["1000", "৳ 1,000"],
];
// Tables, tfoot totals, receipts: always two decimals.
const fixed = [
  ["1245000", "৳ 12,45,000.00"], ["1500.5", "৳ 1,500.50"], [0, "৳ 0.00"], ["-500", "−৳ 500.00"], ["999.995", "৳ 1,000.00"],
  ["5496500.50", "৳ 54,96,500.50"], ["123456789012345.67", "৳ 12,34,56,78,90,12,345.67"], [null, "৳ —"],
];
const short = [["4350000", "৳ 43.5L"], ["12000000", "৳ 1.2Cr"], ["85000", "৳ 85,000"], ["100000", "৳ 1L"], ["-4350000", "−৳ 43.5L"]];

let failed = 0;
for (const [input, want] of full) { const got = formatBDT(input); if (got !== want) { failed++; console.log("FAIL formatBDT", input, got, "≠", want); } }
for (const [input, want] of fixed) { const got = formatBDTFixed(input); if (got !== want) { failed++; console.log("FAIL formatBDTFixed", input, got, "≠", want); } }
for (const [input, want] of short) { const got = formatBDTShort(input); if (got !== want) { failed++; console.log("FAIL formatBDTShort", input, got, "≠", want); } }
console.log(failed ? `money: ${failed} failed` : `money: ${full.length + fixed.length + short.length} passed`);
if (failed) process.exit(1);
