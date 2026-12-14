import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/auth/auth-card";
import { SubmitButton } from "@/components/auth/submit-button";
import { confirmLink } from "@/actions/links";
import { isLinkType } from "@/lib/auth-links";

export async function generateMetadata() {
  const t = await getTranslations("links");
  return { title: `Kosh · ${t("confirmTitle")}` };
}

// GET only shows a button. Verifying here would let link previews (WhatsApp, Outlook) use up the one-time link.
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<{ token_hash?: string; type?: string }> }) {
  const { token_hash: tokenHash, type } = await searchParams;
  if (!tokenHash || !isLinkType(type)) redirect("/auth/link-error?reason=invalid");
  const t = await getTranslations("links");
  return (
    <AuthCard title={t("confirmTitle")} subtitle={type === "invite" ? t("confirmInvite") : t("confirmRecovery")}>
      <form action={confirmLink}>
        <input type="hidden" name="token_hash" value={tokenHash} />
        <input type="hidden" name="type" value={type} />
        <SubmitButton label={t("continue")} pendingLabel={t("continuing")} />
      </form>
    </AuthCard>
  );
}
