import { getLocale, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/ui/feedback";
import { formatDate } from "@/i18n/format";
import type { SessionProfile } from "@/lib/auth";
import { SecuritySection } from "./security-section";
import { whoLabel } from "@/lib/login-id";

/** Body of /account/security (Institution Admin). The Super Admin has it inside /settings. */
export async function SecurityPage({ me }: { me: SessionProfile }) {
  const [t, locale] = await Promise.all([getTranslations("security"), getLocale()]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 760 }}>
      <PageHeader title={t("pageTitle")} sub={t("pageSub", { who: whoLabel(me) })} />
      <SecuritySection lastChanged={me.passwordSetAt ? formatDate(me.passwordSetAt, locale) : null} />
    </div>
  );
}
