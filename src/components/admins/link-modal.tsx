"use client";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/feedback";
import { Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import type { LinkType } from "@/lib/auth-links";

/**
 * Shows a freshly made invite / reset link ONCE. It lives only in this component's state: closing the modal
 * forgets it, and it is never stored on the server. A lost link is replaced by making a new one.
 */
export function LinkModal({ link, email, loginId, name, kind, onClose }: {
  link: string | null; email?: string; loginId?: string; name?: string; kind?: LinkType; onClose: () => void;
}) {
  const t = useTranslations("admins");
  const toast = useToast();
  const copy = async (text: string | null | undefined, done: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ tone: "ok", title: done });
    } catch {
      // Clipboard can be blocked (permissions, non-HTTPS): the field is selectable, so say how to copy by hand.
      toast.show({ tone: "er", title: t("copyFailed") });
    }
  };
  return (
    <Modal open={!!link} onClose={onClose} wide icon="key" tone="pr"
      title={kind === "recovery" ? t("resetLinkTitle") : t("inviteLinkTitle")}
      description={t("linkFor", { who: [name, email].filter(Boolean).join(" · ") || loginId || "" })}
      footer={<><Button onClick={onClose}>{t("done")}</Button>
        <Button variant="primary" icon="copy" onClick={() => copy(link, t("copied"))}>{t("copy")}</Button></>}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {loginId && (
          <div className="lm-id">
            <div><span className="hint">{t("loginIdLabel")}</span><b className="lm-idv mono">{loginId}</b></div>
            <Button size="sm" icon="copy" onClick={() => copy(loginId, t("idCopied"))} aria-label={t("copyIdAria", { id: loginId })}>{t("copyId")}</Button>
          </div>
        )}
        {loginId && <span className="hint">{t("loginIdNote")}</span>}
        <Input readOnly value={link ?? ""} aria-label={t("linkLabel")} onFocus={(e) => e.currentTarget.select()} className="mono" />
        <span className="hint">{t("linkExpiry")}</span>
        <Notice tone="wn">{t("linkWarning")}</Notice>
      </div>
    </Modal>
  );
}
