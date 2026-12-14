import { getLocale, getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, institutionName } from "@/i18n/format";

export async function AuditTable({ showInstitution }: { showInstitution: boolean }) {
  const supabase = await createClient();
  const [{ data: rows, error }, t, locale] = await Promise.all([
    supabase.from("audit_logs")
      .select("id, action, entity, entity_id, details, created_at, profiles(full_name), institutions(name, name_bn)")
      .order("created_at", { ascending: false }).limit(200),
    getTranslations("audit"),
    getLocale(),
  ]);
  // Unknown action codes (added later without a label) are shown as the raw code rather than hidden.
  const action = (a: string) => (t.has(`actions.${a}` as never) ? t(`actions.${a}` as never) : a);
  return (
    <>
      {error && <p className="mb-3 text-sm text-rose-700">{t("loadError")}</p>}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-500"><tr><th className="px-4 py-3">{t("time")}</th><th>{t("action")}</th><th>{t("who")}</th>{showInstitution && <th>{t("institution")}</th>}<th>{t("details")}</th></tr></thead>
          <tbody>
            {rows?.map((r) => {
              const inst = r.institutions as unknown as { name: string; name_bn: string | null } | null;
              return (
                <tr key={r.id} className="border-t border-slate-100 align-top">
                  <td className="whitespace-nowrap px-4 py-3">{formatDateTime(r.created_at, locale)}</td>
                  <td>{action(r.action)}</td>
                  <td>{(r.profiles as unknown as { full_name: string } | null)?.full_name ?? "—"}</td>
                  {showInstitution && <td>{inst ? institutionName(inst, locale) : "—"}</td>}
                  <td className="max-w-xs break-words text-xs text-slate-500">{r.details ? JSON.stringify(r.details) : "—"}</td>
                </tr>
              );
            })}
            {!rows?.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">{t("empty")}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
