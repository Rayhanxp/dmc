// Unit test: exact money sums (src/lib/money.ts helpers + src/lib/report-math.ts). Run: npm run test:unit.
// Every case here is one where JavaScript floats give a wrong answer; the old code used Number() and `+`.
import { compareMoney, fromPaisa, moneyToChartNumber, subMoney, sumMoney } from "../src/lib/money.ts";
import { nextMonth, sumMonthly } from "../src/lib/report-math.ts";

let passed = 0, failed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++;
  else { failed++; console.log(`FAIL ${name}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); }
};
const throws = (name, fn) => { try { fn(); failed++; console.log(`FAIL ${name}: did not throw`); } catch { passed++; } };

// --- proof that the old approach was wrong (documents why this file exists) ---
eq("float: 0.1 + 0.2 is not 0.3", 0.1 + 0.2 === 0.3, false);
eq("float: ten 0.1s", Array(10).fill(0.1).reduce((a, b) => a + b, 0) === 1, false);
eq("float: net that should be 0 is > 0", 0.3 - 0.1 - 0.2 > 0 || 0.3 - 0.1 - 0.2 < 0, true);

// --- sumMoney ---
eq("0.1 + 0.2", sumMoney(["0.1", "0.2"]), "0.30");
eq("numbers in, exact out", sumMoney([0.1, 0.2]), "0.30");
eq("ten 0.10", sumMoney(Array(10).fill("0.10")), "1.00");
eq("10,000 × 0.01", sumMoney(Array(10000).fill("0.01")), "100.00");
eq("100,000 × 0.07", sumMoney(Array(100000).fill("0.07")), "7000.00");
eq("mixed small amounts", sumMoney(["1500.50", "0.05", "999.45", "0.01", "0.99"]), "2501.00");
eq("crore range keeps paisa", sumMoney(["99999999999.99", "0.01", "12345678901.23"]), "112345678901.23");
eq("beyond 2^53 paisa stays exact", sumMoney(["90071992547409.93", "0.01"]), "90071992547409.94");
eq("null/empty count as 0", sumMoney([null, undefined, "", "5"]), "5.00");
eq("empty list", sumMoney([]), "0.00");
eq("negatives", sumMoney(["-0.10", "0.30", "-0.20"]), "0.00");
throws("garbage is never silently dropped", () => sumMoney(["12", "abc"]));

// --- subMoney / compareMoney / fromPaisa ---
eq("0.3 − 0.1 − 0.2 is exactly zero", subMoney(subMoney("0.3", "0.1"), "0.2"), "0.00");
eq("negative result", subMoney("100", "100.01"), "-0.01");
eq("fromPaisa", [fromPaisa(123450n), fromPaisa(-5n), fromPaisa(0n), fromPaisa(7n)], ["1234.50", "-0.05", "0.00", "0.07"]);
eq("compare equal after float-prone sums", compareMoney(sumMoney(["0.1", "0.2"]), "0.3"), 0);
eq("compare order", [compareMoney("10.00", "9.99"), compareMoney("9.99", "10"), compareMoney(null, 0)], [1, -1, 0]);
eq("sort desc by money (was b - a on floats)", ["9.99", "100.00", "10.01", "0.30"].sort((a, b) => compareMoney(b, a)), ["100.00", "10.01", "9.99", "0.30"]);

// --- chart-only number (geometry, never maths) ---
eq("chart number", moneyToChartNumber(sumMoney(["0.1", "0.2"])), 0.3);

// --- sumMonthly (what reports + dashboards use) ---
eq("nextMonth year rollover", nextMonth("2026-12"), "2027-01");
const rows = [
  // three institutions, same month; amounts chosen so float sums drift
  { month: "2026-11-01", collections: "0.10", other_income: "0.20", expenses: "0.30" },
  { month: "2026-11-01", collections: "0.20", other_income: "0.10", expenses: "0.00" },
  { month: "2026-11-01", collections: "1245000.70", other_income: null, expenses: "312500.40" },
  { month: "2026-12-01", collections: "0.01", other_income: "0.02", expenses: "0.03" },
];
eq("monthly sums are exact and net is exact", sumMonthly(rows, "2026-10", "2026-12"), [
  { month: "2026-10", collections: "0.00", other_income: "0.00", expenses: "0.00", net: "0.00" },
  { month: "2026-11", collections: "1245001.00", other_income: "0.30", expenses: "312500.70", net: "932500.60" },
  { month: "2026-12", collections: "0.01", other_income: "0.02", expenses: "0.03", net: "0.00" },
]);
eq("rows outside the range are ignored", sumMonthly([{ month: "2027-01-01", collections: "5", other_income: "0", expenses: "0" }], "2026-12", "2026-12"),
  [{ month: "2026-12", collections: "0.00", other_income: "0.00", expenses: "0.00", net: "0.00" }]);
const many = Array.from({ length: 5000 }, () => ({ month: "2026-12-01", collections: "0.01", other_income: "0.01", expenses: "0.01" }));
eq("5,000 tiny rows", sumMonthly(many, "2026-12", "2026-12")[0], { month: "2026-12", collections: "50.00", other_income: "50.00", expenses: "50.00", net: "50.00" });

console.log(failed ? `report-math: ${failed} failed, ${passed} passed` : `report-math: ${passed} passed, 0 failed`);
if (failed) process.exit(1);
