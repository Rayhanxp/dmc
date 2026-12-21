// The client-demo data set for the STAGING project (docs/STAGING-DEMO.md). Pure data and arithmetic, no database:
// scripts/lib/demo-seed.mjs turns it into calls to the app's own SECURITY DEFINER functions.
//
// Everything is synthetic and says so: institution names contain "Demo", codes are DEM-like and never one of the real
// five (DMC-001, WTI-002, VTC-003, VBM-004, UMC-005), addresses are "Synthetic address …", no phone numbers at all,
// no photos, accounts use @example.com (a reserved domain that receives no mail). Student names are ordinary first +
// last name combinations, not people. Money is whole taka (integers), so the sums below are exact.

/** Emails of the demo accounts. The domain is reserved (RFC 2606): no mail is ever delivered. */
export const DEMO_OWNER = { email: "demo.owner@example.com", name: "Demo Owner" };

export const DEMO_INSTITUTIONS = [
  {
    code: "PDC-091", name: "Padma Demo College", name_bn: "পদ্মা ডেমো কলেজ", address: "Synthetic address 1, Demo Road, Dhaka",
    admin: { email: "demo.padma@example.com", name: "Demo Admin (Padma)" },
    admission: 3000, exam: 800,
    classes: [{ key: "hsc_bmt_11", tuition: 1500 }, { key: "hsc_bmt_12", tuition: 1600 }, { key: "degree_ba", tuition: 1200 }],
    students: 26, seed: 1,
    // salary per month, utilities per month; extra one-off expenses; other income
    expenses: { salary: 14000, utilities: 2200, extra: [["supplies", 3500, 2], ["maintenance", 4200, 4], ["events", 6000, 5]] },
    income: [["donation", 10000, 3, "Alumni donation (synthetic)"], ["rent_income", 2500, 1, "Canteen space rent (synthetic)"]],
    // remittances: [months back from this month for the period, amount, outcome]
    remittances: [[4, 30000, "approved"], [3, 30000, "approved"], [2, 35000, "approved"], [1, 25000, "pending"]],
    exampleExtras: true, // the waiver, the voided payment and the one-time exam charge live here
  },
  {
    code: "MDP-092", name: "Meghna Demo Polytechnic", name_bn: "মেঘনা ডেমো পলিটেকনিক", address: "Synthetic address 2, Demo Road, Narayanganj",
    admin: { email: "demo.meghna@example.com", name: "Demo Admin (Meghna)" },
    admission: 2500, exam: 0,
    classes: [{ key: "ssc_voc_9", tuition: 900 }, { key: "ssc_voc_10", tuition: 1000 }, { key: "hsc_bmt_11", tuition: 1400 }],
    students: 22, seed: 2,
    expenses: { salary: 9000, utilities: 1500, extra: [["supplies", 2800, 3], ["transport", 1800, 1]] },
    income: [["other", 3000, 2, "Workshop sale of practical items (synthetic)"]],
    remittances: [[4, 20000, "approved"], [3, 20000, "reversed"], [2, 22000, "approved"], [1, 18000, "approved"]],
  },
  {
    code: "KDC-093", name: "Karnaphuli Demo School & College", name_bn: "কর্ণফুলী ডেমো স্কুল অ্যান্ড কলেজ",
    address: "Synthetic address 3, Demo Road, Chattogram",
    admin: { email: "demo.karnaphuli@example.com", name: "Demo Admin (Karnaphuli)" },
    admission: 4000, exam: 0,
    classes: [{ key: "ssc_voc_10", tuition: 1100 }, { key: "degree_ba", tuition: 1300 }, { key: "degree_bss", tuition: 1300 }, { key: "masters_ma", tuition: 2000 }],
    students: 28, seed: 3,
    expenses: { salary: 16000, utilities: 2600, extra: [["rent", 5000, 4], ["supplies", 3200, 2], ["maintenance", 2500, 1]] },
    income: [["donation", 15000, 4, "Local well-wisher donation (synthetic)"], ["rent_income", 3000, 2, "Hall rent for an event (synthetic)"]],
    remittances: [[4, 40000, "approved"], [3, 35000, "approved"], [2, 40000, "approved"], [1, 30000, "approved"]],
    hqExpense: { category: "maintenance", amount: 8000, monthsBack: 1, desc: "Head office paid the internet installation (synthetic)" },
  },
];

const FIRST_EN = ["Arif", "Nusrat", "Tanvir", "Farzana", "Rakib", "Sadia", "Imran", "Mahia", "Shakil", "Tasnim", "Fahim", "Jannat",
  "Rafiq", "Sumaiya", "Nayeem", "Lamia", "Sabbir", "Anika", "Rasel", "Mim"];
const LAST_EN = ["Hossain", "Rahman", "Ahmed", "Islam", "Akter", "Khan", "Chowdhury", "Sarkar", "Mia", "Talukder", "Begum", "Uddin"];
const FIRST_BN = ["তানভীর", "নুসরাত", "আরিফ", "ফারজানা", "রাকিব", "সাদিয়া", "ইমরান", "মাহিয়া", "শাকিল", "তাসনিম", "ফাহিম", "জান্নাত",
  "রফিক", "সুমাইয়া", "নাঈম", "লামিয়া"];
const LAST_BN = ["হোসেন", "রহমান", "আহমেদ", "ইসলাম", "আক্তার", "খান", "চৌধুরী", "সরকার", "মিয়া", "তালুকদার"];

/** Deterministic: the same institution always gets the same students (a re-run on a fresh staging looks identical). */
export function studentsFor(inst) {
  const out = [];
  const prefix = inst.code.slice(0, 3);
  for (let k = 0; k < inst.students; k++) {
    const r = (k * 7 + inst.seed * 5) % 1000;
    const bn = k % 3 === 1; // every third name in Bengali script
    const first = bn ? FIRST_BN[r % FIRST_BN.length] : FIRST_EN[r % FIRST_EN.length];
    const last = bn ? LAST_BN[(r + k) % LAST_BN.length] : LAST_EN[(r + k) % LAST_EN.length];
    const gFirst = bn ? FIRST_BN[(r + 3) % FIRST_BN.length] : FIRST_EN[(r + 3) % FIRST_EN.length];
    const classIdx = k % inst.classes.length;
    // Admission: most at the start of the 6-month window; two joined last month, two three months ago.
    const monthsBack = k === inst.students - 1 || k === inst.students - 2 ? 1 : k === 5 || k === 11 ? 3 : 5;
    out.push({
      // 035: the student ID is automatic; `code` is the optional old number (marks the row as demo data).
      k, code: `${prefix}-D${String(k + 1).padStart(3, "0")}`, name: `${first} ${last}`,
      father: `${gFirst} ${last}`, classIdx,
      monthsBack,
      // Previous balance (before this system) for two students per institution.
      opening: k === 3 ? 2500 + inst.seed * 500 : k === 9 ? 1800 : 0,
      pattern: paymentPattern(k),
    });
  }
  return out;
}

/** full: pays everything (in two receipts) · keep1/keep2: owes the last 1 or 2 months · partial: also owes part of a
 *  month · admissionOnly: paid only the first receipt (owes several months). Roughly 60 / 20 / 10 / 10 %. */
function paymentPattern(k) {
  const m = k % 10;
  if (m <= 5) return "full";
  if (m === 6) return "keep1";
  if (m === 7) return "keep2";
  if (m === 8) return "partial";
  return "admissionOnly";
}

/**
 * The receipts for one student, given what they owe now (whole taka) and their monthly tuition. Returns amounts in
 * the order they are recorded (each ≤ what is still owed, so record_payment never refuses them).
 */
export function paymentsFor(pattern, outstanding, monthly) {
  if (outstanding <= 0) return [];
  const half = Math.max(100, Math.round(outstanding / 2 / 100) * 100);
  const split = (total) => (total <= half ? [total] : [half, total - half]);
  switch (pattern) {
    case "full": return split(outstanding);
    case "keep1": return outstanding > monthly ? split(outstanding - monthly) : [];
    case "keep2": return outstanding > 2 * monthly ? split(outstanding - 2 * monthly) : [];
    case "partial": { const t = outstanding - 2 * monthly - 500; return t > 0 ? split(t) : []; }
    case "admissionOnly": { const t = Math.min(outstanding, half); return t > 0 ? [t] : []; }
    default: return [];
  }
}

/** Taka with lakh grouping and 2 decimals, as the app shows it (integers only here). */
export const taka = (n) => `৳ ${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Same minimum as the app (src/lib/validators/password.ts). */
export const PASSWORD_MIN_DEMO = 8;
