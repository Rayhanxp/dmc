"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { reviewSubmission } from "@/actions/remittance-review";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Icon } from "@/components/ui/icons";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";

const QUICK = ["slip", "reference", "amount"] as const;

/**
 * Approve / Reject with the confirmation dialogs of design/Modals.dc.html. Every figure arrives pre-formatted from the
 * server (computed in SQL); nothing is calculated here. Rejecting needs a message to the admin (3+ characters).
 */
export function ReviewButtons({ id, psNo, amount, subtitle, rejectSubtitle, reference, available, received, institution, previewMode }: {
  id: string; psNo: string; amount: string; subtitle: string; rejectSubtitle: string; reference: string | null;
  available: string; received: string; institution: string;
  /** Dev previews only: open a dialog on first render (the reject one with its "reason required" error). */
  previewMode?: "approve" | "reject";
}) {
  const t = useTranslations("payments");
  const toast = useToast();
  const router = useRouter();
  const [mode, setMode] = useState<"approve" | "reject" | null>(null);
  const [note, setNote] = useState("");
  const [quick, setQuick] = useState<(typeof QUICK)[number] | null>(null);
  const [noteErr, setNoteErr] = useState(false);
  // Open after mount: a dialog is a portal, so rendering it on the server would not match the client.
  useEffect(() => { if (previewMode) { setMode(previewMode); setNoteErr(previewMode === "reject"); } }, [previewMode]);

  const run = async (approve: boolean): Promise<string | void> => {
    if (!approve && note.trim().length < 3) { setNoteErr(true); return t("review.noteRequired"); }
    const r = await reviewSubmission({ id, approve, note: approve ? undefined : note.trim() });
    if (r.error) return r.error;
    if (r.ok) toast.show({ tone: approve ? "ok" : "wn", title: r.ok, body: psNo });
    setNote(""); setQuick(null); setNoteErr(false);
    router.refresh();
  };

  return (
    <>
      <div style={{ display: "flex", gap: 10 }}>
        <Button variant="danger" style={{ flex: 1 }} onClick={() => setMode("reject")}>{t("review.reject")}</Button>
        <Button variant="primary" icon="check" style={{ flex: 2 }} onClick={() => setMode("approve")}>{t("review.approve")}</Button>
      </div>

      <ConfirmDialog open={mode === "approve"} onClose={() => setMode(null)} onConfirm={() => run(true)} tone="ok" icon="check"
        title={t("approveDialog.title", { amount })} description={subtitle} confirmLabel={t("review.approve")}>
        <div>
          <div className="kvr"><span>{t("review.reference")}</span><b>{reference ?? "—"}</b></div>
          <div className="kvr"><span>{t("ifApproved.available", { name: institution })}</span><b className="nw">{available}</b></div>
          <div className="kvr" style={{ borderBottom: 0 }}><span>{t("ifApproved.received")}</span><b className="nw">{received}</b></div>
        </div>
        <div className="tx"><Icon name="info" /><span className="hint" style={{ fontSize: 13 }}>{t("approveDialog.final")}</span></div>
      </ConfirmDialog>

      <ConfirmDialog open={mode === "reject"} onClose={() => { setMode(null); setNoteErr(false); }} onConfirm={() => run(false)} tone="er" icon="x"
        title={t("rejectDialog.title", { ps: psNo })} description={rejectSubtitle} confirmLabel={t("rejectDialog.confirm")}>
        <div className="fl">
          <span className="flb" id={`quick-${id}`}>{t("rejectDialog.quick")}</span>
          <div className="seg" role="group" aria-labelledby={`quick-${id}`}>
            {QUICK.map((q) => (
              <button key={q} type="button" className={quick === q ? "on" : ""} aria-pressed={quick === q}
                onClick={() => { setQuick(q); setNote(t(`rejectDialog.reasons.${q}`)); setNoteErr(false); }}>{t(`rejectDialog.quickLabels.${q}`)}</button>
            ))}
          </div>
        </div>
        <Field label={t("rejectDialog.message")} required id={`reject-note-${id}`} error={noteErr ? t("review.noteRequired") : undefined}>
          <Textarea id={`reject-note-${id}`} rows={3} maxLength={500} value={note} placeholder={t("rejectDialog.placeholder")}
            onChange={(e) => { setNote(e.target.value); if (e.target.value.trim().length >= 3) setNoteErr(false); }} />
        </Field>
        <div className="tx"><Icon name="info" /><span className="hint" style={{ fontSize: 13 }}>{t("rejectDialog.final")}</span></div>
      </ConfirmDialog>
    </>
  );
}
