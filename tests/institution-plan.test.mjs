// Unit test for scripts/lib/institution-plan.mjs and the real institutions file.
import { readFileSync } from "node:fs";
import { plan, rpcArgs, validate } from "../scripts/lib/institution-plan.mjs";

let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; if (!c) console.log("FAIL " + n + "  " + x); };
const file = JSON.parse(readFileSync(new URL("../scripts/institutions.initial.json", import.meta.url), "utf8")).institutions;

check("initial file is valid", validate(file).length === 0, validate(file).join("; "));
check("initial file has no phone numbers", file.every((x) => !("phone" in x)));
check("codes as agreed", file.map((x) => x.code).join(",") === "DMC-001,WTI-002,VTC-003,VBM-004,UMC-005");

let p = plan(file, []);
check("empty DB: everything is created", p.every((s) => s.action === "create") && p.length === file.length);
const existing = [{ code: "DMC-001", name: "Dhaka Management College", address: "Mirpur-10, Dhaka", board_college_code: "50138", phone: "01711000000", name_bn: "edited by admin" }];
p = plan(file, existing);
check("re-run: existing code is skipped, not duplicated", p[0].action === "skip" && p.filter((s) => s.action === "create").length === file.length - 1);
check("admin-entered differences are reported, never overwritten", p[0].diffs.some((d) => d.field === "name_bn" && d.db === "edited by admin"));
p = plan(file, [{ code: "XYZ-009", eiin: "132509" }]);
check("EIIN used by another institution = conflict, not created", p.find((s) => s.code === "UMC-005").action === "conflict");
check("rpc args send no phone", rpcArgs(file[0]).p_phone === null && rpcArgs(file[4]).p_established_year === 2005);
check("bad code rejected", validate([{ code: "DMC1", name: "Abc", address: "Dhaka" }]).length === 1);
check("duplicate code in file rejected", validate([{ code: "AAA-001", name: "Abc", address: "Dhaka" }, { code: "AAA-001", name: "Abd", address: "Dhaka" }]).some((e) => /duplicate code/.test(e)));
check("phone in file rejected", validate([{ code: "AAA-001", name: "Abc", address: "Dhaka", phone: "017" }]).some((e) => /phone/.test(e)));

console.log(`institution-plan: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
