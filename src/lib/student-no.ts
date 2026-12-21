// Student ID (migration 035): 8 digits IIYYSSSS stored as text, shown grouped II-YY-SSSS.
// II = institution number, YY = admission year, SSSS = serial. Assigned by the database only; never typed.

const ID = /^\d{8}$/;

/** "01260001" → "01-26-0001". Anything that is not an 8-digit ID is returned unchanged ("" for null). */
export function formatStudentNo(no: string | null | undefined): string {
  if (!no) return "";
  return ID.test(no) ? `${no.slice(0, 2)}-${no.slice(2, 4)}-${no.slice(4)}` : no;
}

/** What a typed ID looks like once digits are kept ("01-26-0001" → "01260001"); null when it is not an ID. */
export function parseStudentNo(text: string): string | null {
  const d = text.replace(/[\s-]/g, "");
  return ID.test(d) ? d : null;
}
