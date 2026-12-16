import { getLocale, getTranslations } from "next-intl/server";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { CollectView } from "@/components/collect/collect-view";
import { ReceiptView } from "@/components/collect/receipt-view";
import type { Locale } from "@/i18n/config";
import { CLASSES, GRADUATED, INST, OPTIONS, PAID_UP, RECEIPT, RECEIPT_GRAD, RECEIPT_VOID, ROWS } from "./sample";

export const metadata = { title: "Kosh · Collect fee preview (dev)" };

// Dev-only preview of /collect and /collect/[id] (PR 5.3a). Invented sample; never written to any database.
// ?v=search (default) | missing | empty | student | paidup | receipt | new | void; 5.3b: all (status filter) | grad | rgrad. Saving needs a signed-in admin and fails here.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { v = "search", q } = await searchParams;
  const locale = (await getLocale()) as Locale;
  const p = { student: null, q: q ?? null, status: v === "all" ? "all" as const : "active" as const, page: 1 };
  const body = v === "student" || v === "paidup" || v === "grad"
    ? <CollectView mode={{ kind: "student", data: v === "paidup" ? PAID_UP : v === "grad" ? GRADUATED : OPTIONS, inst: INST }} p={p} today="2026-12-16" locale={locale} />
    : v === "receipt" || v === "new" || v === "void" || v === "rgrad"
      ? <ReceiptView r={v === "void" ? RECEIPT_VOID : v === "rgrad" ? RECEIPT_GRAD : RECEIPT} justSaved={v === "new"} locale={locale} />
      : <CollectView mode={{ kind: "search", rows: v === "empty" ? [] : ROWS, total: v === "empty" ? 0 : ROWS.length, classes: CLASSES, missing: v === "missing" }}
          p={p} today="2026-12-16" locale={locale} />;
  return (
    <NavPathOverride path="/collect"><InstitutionShell {...institutionNav(await getTranslations("nav"))} institution={{ name: "Sample Model School", code: "SMP-000" }}
      user={{ name: "Kamal Hossain", role: "Institution Admin", email: "admin@example.com" }}>
      {body}
    </InstitutionShell></NavPathOverride>
  );
}
