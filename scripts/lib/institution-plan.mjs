// Pure planning logic for bootstrap-institutions.mjs (no network; unit-tested in tests/institution-plan.test.mjs).

export const FIELDS = ["name", "name_bn", "address", "eiin", "board_college_code", "established_year"];

/** Validates the JSON file. Returns a list of problems (empty = ok). Formats mirror the DB constraints of migration 011. */
export function validate(list) {
  const errs = [];
  if (!Array.isArray(list) || list.length === 0) return ["institutions list is empty"];
  const seen = { code: new Set(), eiin: new Set(), board_college_code: new Set() };
  list.forEach((x, i) => {
    const at = `#${i + 1} (${x?.code ?? "?"})`;
    if (!/^[A-Z]{2,5}-\d{3}$/.test(x?.code ?? "")) errs.push(`${at}: code must look like DMC-001`);
    if (!x?.name || x.name.trim().length < 3) errs.push(`${at}: name is required`);
    if (!x?.address || x.address.trim().length < 3) errs.push(`${at}: address is required`);
    if (x?.eiin != null && !/^\d{6}$/.test(x.eiin)) errs.push(`${at}: EIIN must be 6 digits`);
    if (x?.board_college_code != null && !/^\d{3,8}$/.test(x.board_college_code)) errs.push(`${at}: board_college_code must be digits`);
    if (x?.established_year != null && !(Number.isInteger(x.established_year) && x.established_year >= 1800 && x.established_year <= 2100)) errs.push(`${at}: established_year out of range`);
    if ("phone" in (x ?? {})) errs.push(`${at}: phone is not set by the bootstrap (admins add it in Settings)`);
    for (const k of ["code", "eiin", "board_college_code"]) {
      if (x?.[k] == null) continue;
      if (seen[k].has(x[k])) errs.push(`${at}: duplicate ${k} ${x[k]} in the file`);
      seen[k].add(x[k]);
    }
  });
  return errs;
}

/**
 * Decides what to do for each institution in the file, given what is already in the database.
 *  - create:   code not in the DB (and its EIIN / board code are not used by another institution)
 *  - skip:     code exists. Nothing is written, even if values differ: admin-entered data wins. Differences are reported.
 *  - conflict: code is new but its EIIN or board code already belongs to another institution. Nothing is written.
 */
export function plan(desired, existing) {
  const byCode = new Map(existing.map((e) => [e.code, e]));
  return desired.map((d) => {
    const e = byCode.get(d.code);
    if (e) {
      const diffs = FIELDS.filter((f) => d[f] != null && String(d[f]) !== String(e[f] ?? "")).map((f) => ({ field: f, file: d[f], db: e[f] ?? null }));
      return { action: "skip", code: d.code, name: d.name, diffs };
    }
    const clash = existing.find((x) => (d.eiin && x.eiin === d.eiin) || (d.board_college_code && x.board_college_code === d.board_college_code));
    if (clash) return { action: "conflict", code: d.code, name: d.name, reason: `EIIN/board code already used by ${clash.code}` };
    return { action: "create", code: d.code, name: d.name, row: d };
  });
}

/** Named arguments for create_institution (migration 011), exactly what the app sends. */
export function rpcArgs(d) {
  return {
    p_name: d.name, p_code: d.code, p_address: d.address, p_name_bn: d.name_bn ?? null, p_phone: null,
    p_eiin: d.eiin ?? null, p_board_college_code: d.board_college_code ?? null, p_established_year: d.established_year ?? null,
  };
}
