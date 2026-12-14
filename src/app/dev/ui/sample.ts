// SAMPLE DATA FOR THE DEV GALLERY ONLY. /dev is a 404 in production; nothing here is ever shown to real users.
export type SampleInst = { id: string; name: string; code: string; collected: string; expenses: string; sent: string; pending: string; status: "active" | "inactive" };

export const SAMPLE_INSTITUTIONS: SampleInst[] = [
  { id: "1", name: "Dhaka Management College", code: "DMC-001", collected: "1245000", expenses: "312500", sent: "650000", pending: "120000", status: "active" },
  { id: "2", name: "Western Technical Institute", code: "WTI-002", collected: "986000", expenses: "254000", sent: "500000", pending: "0", status: "active" },
  { id: "3", name: "Victoria Technical College", code: "VTC-003", collected: "1520000", expenses: "410000", sent: "800000", pending: "75000", status: "active" },
  { id: "4", name: "Valuka Business Management College", code: "VBM-004", collected: "640500.50", expenses: "198000", sent: "300000", pending: "0", status: "inactive" },
  { id: "5", name: "Uttara Management College", code: "UMC-005", collected: "1105000", expenses: "296000", sent: "600000", pending: "50000", status: "active" },
];
/** Pre-computed totals, as SQL would return them (the UI never sums money in JS). */
export const SAMPLE_TOTALS = { collected: "5496500.50", expenses: "1470500", sent: "2850000", pending: "245000" };

export type SamplePayment = { id: string; receipt: string; student: string; cls: string; amount: string; method: string; at: string };
export const SAMPLE_PAYMENTS: SamplePayment[] = [
  { id: "a", receipt: "DMC-2026-00412", student: "Rafiq Ahmed", cls: "HSC 1st yr", amount: "4500", method: "Cash", at: "আজ ১০:১২" },
  { id: "b", receipt: "DMC-2026-00411", student: "Nusrat Jahan", cls: "BBA 2nd yr", amount: "12000", method: "bKash", at: "আজ ০৯:৪০" },
  { id: "c", receipt: "DMC-2026-00410", student: "Tanvir Hasan", cls: "Diploma 3rd", amount: "1500.50", method: "Bank", at: "গতকাল" },
];
