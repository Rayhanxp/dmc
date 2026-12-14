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
export function LinkModal({ link, email, kind, onClose }: { link: string | null; email?: string; kind?: LinkType; onClose: () => void }) {
  const t = useTranslations("admins");
  const toast = useToast();
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast.show({ tone: "ok", title: t("copied") });
    } catch {
      // Clipboard can be blocked (permissions, non-HTTPS): the field is selectable, so say how to copy by hand.
      toast.show({ tone: "er", title: t("copyFailed") });
    }
  };
  return (
    <Modal open={!!link} onClose={onClose} wide icon="key" tone="pr"
      title={kind === "recovery" ? t("resetLinkTitle") : t("inviteLinkTitle")}
      description={t("linkFor", { email: email ?? "" })}
      footer={<><Button onClick={onClose}>{t("done")}</Button><Button variant="primary" icon="copy" onClick={copy}>{t("copy")}</Button></>}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Input readOnly value={link ?? ""} aria-label={t("linkLabel")} onFocus={(e) => e.currentTarget.select()} className="mono" />
        <span className="hint">{t("linkExpiry")}</span>
        <Notice tone="wn">{t("linkWarning")}</Notice>
      </div>
    </Modal>
  );
}
