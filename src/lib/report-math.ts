// Pure report arithmetic (no server/DB imports) so it can be unit-tested directly with Node.
// Money is always exact: NUMERIC strings → BigInt paisa via src/lib/money.ts, never Number().

/** "2026-12" → "2027-01". */
export const nextMonth = (m: string) => { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
