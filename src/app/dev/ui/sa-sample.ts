// SAMPLE DATA FOR DEV PREVIEWS ONLY (/dev is a 404 in production). Never written to any database.
// The institutions are the real five (scripts/institutions.initial.json); every money figure below is invented
// so the screens can be compared with the design artboards. "real" variants use zeros: what production shows today.
import initial from "../../../../scripts/institutions.initial.json";
import type { InstitutionProfile, InstitutionRow, MonthPoint, PendingSummary } from "@/lib/institution-data";
import { nextMonth } from "@/lib/report-math";
import type { RemittanceOverview, ReviewInfo, SubmissionRow } from "@/lib/remittance-data";

type Inst = { code: string; name: string; name_bn: string; address: string; board_college_code?: string };
const REAL = (initial.institutions as Inst[]);

const zero = {
  studentsTotal: 0, studentsActive: 0, owing: 0, newStudents: 0, paymentsCount: 0,
  outstanding: "0.00", billedTotal: "0.00", collections: "0.00", otherIncome: "0.00", expenses: "0.00", approved: "0.00", pending: "0.00", pendingCount: 0,
};

/** The five real institutions with no activity yet (what a fresh production database shows). */
export const REAL_EMPTY_ROWS: InstitutionRow[] = REAL.map((i, n) => ({
  id: `00000000-0000-4000-8000-00000000000${n + 1}`, name: i.name, name_bn: i.name_bn, code: i.code, address: i.address,
  status: "active", createdAt: "2026-12-01T04:00:00Z", ...zero,
}));

const ACTIVITY: Partial<InstitutionRow>[] = [
  { studentsTotal: 412, studentsActive: 405, owing: 96, newStudents: 31, paymentsCount: 1184, collections: "1864500.00", otherIncome: "45000.00", expenses: "692000.00", outstanding: "310000.00", billedTotal: "2174500.00", approved: "950000.00", pending: "100000.00", pendingCount: 1 },
  { studentsTotal: 245, studentsActive: 240, owing: 71, newStudents: 12, paymentsCount: 702, collections: "998000.00", otherIncome: "0.00", expenses: "385500.00", outstanding: "264000.00", billedTotal: "1262000.00", approved: "500000.00", pending: "200000.00", pendingCount: 1 },
  { studentsTotal: 358, studentsActive: 352, owing: 64, newStudents: 22, paymentsCount: 951, collections: "1520000.00", otherIncome: "12500.50", expenses: "548000.00", outstanding: "235500.00", billedTotal: "1755500.00", approved: "800000.00", pending: "180000.00", pendingCount: 1 },
  { studentsTotal: 214, studentsActive: 209, owing: 40, newStudents: 9, paymentsCount: 583, collections: "876000.00", otherIncome: "0.00", expenses: "312000.00", outstanding: "142000.00", billedTotal: "1018000.00", approved: "450000.00", pending: "140000.00", pendingCount: 1 },
  { studentsTotal: 296, studentsActive: 290, owing: 52, newStudents: 12, paymentsCount: 760, collections: "1205000.50", otherIncome: "8000.00", expenses: "471200.00", outstanding: "198000.00", billedTotal: "1403000.50", approved: "640000.00", pending: "0.00", pendingCount: 0 },
];

/** The same five with invented activity (sample only). */
export const SAMPLE_ROWS: InstitutionRow[] = REAL_EMPTY_ROWS.map((r, i) => ({ ...r, ...ACTIVITY[i] }));

export const SAMPLE_PENDING: PendingSummary = {
  count: 4, total: "620000.00", oldest: "2026-12-11T05:00:00Z",
  institutionIds: [SAMPLE_ROWS[0].id, SAMPLE_ROWS[2].id, SAMPLE_ROWS[3].id, SAMPLE_ROWS[1].id],
};
export const NO_PENDING: PendingSummary = { count: 0, total: "0.00", oldest: null, institutionIds: [] };

const COL = [520000, 580000, 640000, 610000, 700000, 790000, 830000, 870000, 940000, 1010000, 1060000, 413500.5];
const EXP = [200000, 215000, 240000, 225000, 260000, 280000, 300000, 305000, 330000, 345000, 360000, 348700];
const APR = [260000, 270000, 300000, 305000, 330000, 360000, 380000, 395000, 420000, 440000, 470000, 410000];

export function sampleMonths(year: number, filled: boolean): MonthPoint[] {
  const out: MonthPoint[] = [];
  let m = `${year}-01`;
  for (let i = 0; i < 12; i++, m = nextMonth(m)) {
    out.push({ month: m, collections: filled ? COL[i].toFixed(2) : "0.00", expenses: filled ? EXP[i].toFixed(2) : "0.00", approved: filled ? APR[i].toFixed(2) : "0.00" });
  }
  return out;
}

/** Profile of one of the real institutions as created by the bootstrap script (phone/EIIN/year are not set there). */
export function realProfile(n: number, inactive = false): InstitutionProfile {
  const i = REAL[n], r = REAL_EMPTY_ROWS[n];
  return {
    id: r.id, name: i.name, name_bn: i.name_bn, code: i.code, address: i.address, phone: null, eiin: null,
    board_college_code: i.board_college_code ?? null, established_year: null, created_at: r.createdAt,
    status: inactive ? "inactive" : "active", status_reason: inactive ? "Session closed for renovation (sample)" : null,
  };
}

// ── Payment submissions (dev preview only; invented amounts and references) ──

const SUB: [number, string, string, SubmissionRow["method"], string, SubmissionRow["status"], string, string | null][] = [
  // [institution index, ps, amount, method, period, status, submitted, reference]
  [0, "PS-0148", "100000.00", "bank", "2026-11-01", "pending", "2026-12-07T05:10:00Z", "TRX-88231947"],
  [2, "PS-0147", "180000.00", "bkash", "2026-11-01", "pending", "2026-12-08T09:00:00Z", "9K3X4F7QLM"],
  [1, "PS-0146", "200000.00", "bank", "2026-11-01", "pending", "2026-12-09T08:05:00Z", "TRX-88231950"],
  [4, "PS-0145", "140000.00", "cash", "2026-11-01", "pending", "2026-12-09T11:20:00Z", null],
  [3, "PS-0144", "120000.00", "bank", "2026-10-01", "approved", "2026-12-02T04:30:00Z", "TRX-88230011"],
  [0, "PS-0143", "75000.00", "nagad", "2026-10-01", "approved", "2026-11-28T10:00:00Z", "NG7781230"],
  [1, "PS-0142", "50000.00", "bank", "2026-10-01", "rejected", "2026-12-01T09:45:00Z", "TRX-88229870"],
  [2, "PS-0141", "60000.50", "cash", "2026-10-01", "approved", "2026-11-25T07:15:00Z", null],
  [4, "PS-0140", "90000.00", "bkash", "2026-09-01", "reversed", "2026-11-20T06:30:00Z", "8BX2KQ7TRE"],
  [1, "PS-0139", "110000.00", "bank", "2026-09-01", "approved", "2026-10-18T08:00:00Z", "TRX-88221402"],
];
export const SAMPLE_SUBMISSIONS: SubmissionRow[] = SUB.map(([i, ps, amount, method, period, status, at, ref], n) => ({
  id: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`, psNo: ps, institutionId: REAL_EMPTY_ROWS[i].id,
  instName: REAL[i].name, instNameBn: REAL[i].name_bn, instCode: REAL[i].code, amount, period, method,
  paidOn: at.slice(0, 10), reference: ref, note: null, status, submittedAt: at,
  reviewedAt: status === "pending" ? null : at < "2026-11" ? "2026-10-20T06:00:00Z" : "2026-12-03T06:00:00Z", reviewNote: status === "rejected" ? "Reference does not match the bank statement" : null,
}));
export const SAMPLE_REM_OVERVIEW: RemittanceOverview = {
  pendingCount: 4, pendingTotal: "620000.00", approvedMonthCount: 1, approvedMonthTotal: "120000.00",
  rejectedMonthCount: 1, rejectedMonthTotal: "50000.00", receivedTotal: "4345000.00",
  reversedCount: 1, reversedTotal: "90000.00",
  counts: { pending: 4, approved: 31, rejected: 3, reversed: 1, all: 39 },
};
export const EMPTY_REM_OVERVIEW: RemittanceOverview = {
  pendingCount: 0, pendingTotal: "0.00", approvedMonthCount: 0, approvedMonthTotal: "0.00", rejectedMonthCount: 0, rejectedMonthTotal: "0.00",
  receivedTotal: "0.00", reversedCount: 0, reversedTotal: "0.00", counts: { pending: 0, approved: 0, rejected: 0, reversed: 0, all: 0 },
};
export const SAMPLE_REVIEW_INFO: ReviewInfo = { available: "222500.00", receivedTotal: "4345000.00", referenceUses: 0, submitter: "Kamal Hossain",
  freeAtApproval: "222500.00", approvedAt: null, reversedAt: null, reversedBy: null, reversalReason: null,
  tag: { net: "253500.00", tagged: "0.00", pendingTagged: "120000.00", remaining: "253500.00" } };
/** Review facts as the database would return them for one sample row (approval time; the reversal for PS-0140). */
export function sampleReviewInfo(r: SubmissionRow): ReviewInfo {
  const approvedAt = r.status === "approved" || r.status === "reversed" ? r.reviewedAt : null;
  return r.status === "reversed"
    ? { ...SAMPLE_REVIEW_INFO, approvedAt, reversedAt: "2026-12-10T05:40:00Z", reversedBy: "Super Admin",
        reversalReason: "The money never reached our account; it was approved by mistake." }
    : { ...SAMPLE_REVIEW_INFO, approvedAt };
}
