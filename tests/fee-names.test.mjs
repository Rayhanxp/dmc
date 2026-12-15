// Unit tests for feeName / feeOtherName (src/components/school/class-name.ts, PR 5.2b): the Bangla name only in bn,
// the English name everywhere else (receipts use `name` directly and never call these).
import { feeName, feeOtherName } from "../src/components/school/class-name.ts";

let failed = 0, passed = 0;
const eq = (got, want, label) => { if (got === want) passed++; else { failed++; console.log("FAIL", label, "got", got, "want", want); } };
const exam = { name: "Exam Fee", nameBn: "পরীক্ষা ফি" };
const lab = { name: "Computer lab", nameBn: null };
eq(feeName(exam, "bn"), "পরীক্ষা ফি", "bn uses the Bangla name");
eq(feeName(exam, "en"), "Exam Fee", "en uses the English name");
eq(feeName(lab, "bn"), "Computer lab", "bn without a Bangla name falls back to the name");
eq(feeName({ name: "Exam Fee", nameBn: "   " }, "bn"), "Exam Fee", "blank Bangla name is ignored");
eq(feeOtherName(exam, "bn"), "Exam Fee", "bn: English shown small");
eq(feeOtherName(exam, "en"), "পরীক্ষা ফি", "en: Bangla shown small");
eq(feeOtherName(lab, "en"), null, "no other name");
eq(feeOtherName({ name: "Fee", nameBn: "Fee" }, "bn"), null, "same text is not repeated");
console.log(`fee-names: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
