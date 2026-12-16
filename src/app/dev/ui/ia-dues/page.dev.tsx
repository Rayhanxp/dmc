import { getLocale, getTranslations } from "next-intl/server";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { DuesView } from "@/components/dues/dues-view";
import { OpeningBulk } from "@/components/dues/opening-bulk";
import type { Locale } from "@/i18n/config";
import type { DuesParams } from "@/lib/dues-data";
import { CLASSES, LIST, OPENING_CLASS, OPENING_CSV, OPENING_OK, OPTS, WAIVER } from "./sample";

export const metadata = { title: "Kosh · Student dues preview (dev)" };

// Dev-only preview of /dues and /dues/opening (PR 5.3b). Invented sample; never written to any database.
// ?v=list (default) | month | empty | waiver | oclass | ocsv | ook. Saving needs a signed-in admin and fails here.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { v = "list" } = await searchParams;
  const locale = (await getLocale()) as Locale;
  const p: DuesParams = { classId: null, section: null, status: "all", month: v === "month" ? "2026-11" : null, sort: "amount", page: 1 };
  const data = v === "empty" ? { rows: [], total: 0, totalDue: "0.00", oldest: null }
    : v === "month" ? { ...LIST, total: 96, totalDue: "141500.00", oldest: "2026-11-01", rows: LIST.rows.map((r) => ({ ...r, outstanding: "1500.00", dueItems: 1, oldestDue: "2026-11-01" })) } : LIST;
  const opening = v === "oclass" ? OPENING_CLASS : v === "ocsv" ? OPENING_CSV : v === "ook" ? OPENING_OK : null;
  return (
    <NavPathOverride path="/dues"><InstitutionShell {...institutionNav(await getTranslations("nav"))} institution={{ name: "Dhaka Management College", code: "DMC-001" }}
      user={{ name: "Kamal Hossain", role: "Institution Admin", email: "admin@example.com" }}>
      {opening ? <OpeningBulk classes={CLASSES} sections={["A", "B"]} sample={opening} />
        : <DuesView data={data} p={p} opts={OPTS} locale={locale} basePath="/dev/ui/ia-dues" waiverSample={v === "waiver" ? WAIVER : undefined} />}
    </InstitutionShell></NavPathOverride>
  );
}
