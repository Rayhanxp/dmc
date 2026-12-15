// Renders the voucher samples in docs/samples/ from FIXTURES ONLY (nothing is read from or written to any database).
//   node --conditions=react-server --experimental-strip-types --no-warnings scripts/receipt-samples/make.ts
// The institution is fictional on purpose ("SMP-000"), so a sample can never be mistaken for a real receipt.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { amountInWords } from "./amount-words.ts";
import { buildVoucher, type VoucherData } from "./voucher.ts";

// Quick self-check of the words helper (full unit tests come with PR 5.3).
const cases: [string, string][] = [
  ["3500.00", "Three thousand five hundred taka only"],
  ["125000.50", "One lakh twenty-five thousand taka and fifty paisa only"],
  ["10000000", "One crore taka only"],
  ["0.75", "Zero taka and seventy-five paisa only"],
];
for (const [v, want] of cases) if (amountInWords(v) !== want) throw new Error(`amountInWords(${v}) = ${amountInWords(v)}`);

const base: VoucherData = {
  institution: { name: "Sample Business Management College", address: "Station Road, Valuka, Mymensingh (2nd floor)", phone: "01700-000000", eiin: "000000" },
  receiptNo: "SMP-000-2026-000123", dateText: "15 Dec 2026, 10:30",
  student: { name: "শ্রাবন্তী ক্ষমা চৌধুরী", code: "SMP-0042", className: "11 (HSC BMT)", section: "A", roll: "17" },
  lines: [
    { label: "Monthly tuition fee", period: "Dec 2026", amount: "2500.00" },
    { label: "Examination fee", period: "Dec 2026", amount: "1000.00" },
  ],
  total: "3500.00", method: "bKash", reference: "TRX-88231947",
  previousDues: "6000.00", currentDues: "2500.00",
  note: "ডিসেম্বরের বেতন ও পরীক্ষার ফি একসঙ্গে জমা", receivedBy: "Kamal Hossain", printedAt: "15 Dec 2026, 10:31",
  voided: false, voidReason: null,
};
const voided: VoucherData = { ...base, voided: true, voidReason: "ভুল শিক্ষার্থীর নামে আদায় (wrong student)" };

const out = join(process.cwd(), "docs", "samples");
mkdirSync(out, { recursive: true });
for (const [file, d, v] of [
  ["receipt-A-a5.pdf", base, "a5"], ["receipt-A-a5-void.pdf", voided, "a5"],
  ["receipt-B-a4-two-copies.pdf", base, "a4x2"], ["receipt-B-a4-two-copies-void.pdf", voided, "a4x2"],
] as const) {
  const bytes = await buildVoucher(d, v);
  writeFileSync(join(out, file), bytes);
  console.log(`${file}: ${(bytes.length / 1024).toFixed(1)} KB`);
}
