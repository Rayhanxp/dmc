// SAMPLE DATA FOR DEV PREVIEWS ONLY (/dev is a 404 in production). Never written to any database.
// The institutions are the real five (scripts/institutions.initial.json); every money figure below is invented
// so the screens can be compared with the design artboards. "real" variants use zeros: what production shows today.
import initial from "../../../../scripts/institutions.initial.json";
import type { InstitutionProfile, InstitutionRow, MonthPoint, PendingSummary } from "@/lib/institution-data";
import { nextMonth } from "@/lib/report-math";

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
