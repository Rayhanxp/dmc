"use client";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { inviteAdmin, setAdminActive } from "@/actions/admins";
import { newAdminLink, type LinkActionResult } from "@/actions/institutions";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { LinkModal } from "@/components/admins/link-modal";
import type { LinkType } from "@/lib/auth-links";

type Shown = { link: string; email?: string; loginId?: string; name?: string; kind?: LinkType } | null;
export type InstitutionChoice = { id: string; label: string };
/** What the row actions need (no email shown in dialogs beyond the name). */
export type AdminTarget = { id: string; name: string; status: "active" | "invited" | "inactive"; role: "super_admin" | "institution_admin" };

/**
 * "Invite a new admin" card (6b). Institution Admin: pick the institution. Super Admin: a second confirmation first
 * ("this person will see everything of every institution"). The link is shown once in LinkModal and never stored.
 */
export function InviteAdminCard({ institutions, emailMode }: { institutions: InstitutionChoice[]; emailMode: "link" | "smtp" }) {
  const t = useTranslations("adminMgmt.invite");
  const ta = useTranslations("admins");
  const toast = useToast();
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const confirm = useRef<HTMLInputElement>(null);
  const [role, setRole] = useState<"institution_admin" | "super_admin">("institution_admin");
  const [asking, setAsking] = useState(false);
  const [shown, setShown] = useState<Shown>(null);
  const [state, run, pending] = useActionState<LinkActionResult, FormData>(inviteAdmin, {});

  useEffect(() => {
    if (confirm.current) confirm.current.value = "";
    if (state.link) { setShown({ link: state.link, email: state.email, loginId: state.loginId, name: state.name, kind: state.kind }); setRole("institution_admin"); router.refresh(); }
    else if (state.emailed && state.ok) { toast.show({ tone: "ok", title: state.ok }); setRole("institution_admin"); router.refresh(); }
  }, [state, toast, router]);

  return (
    <section className="cd am-invite" id="invite" aria-labelledby="am-invite-t">
      <div className="hd"><div><div className="ch1" id="am-invite-t">{t("title")}</div><div className="sub">{t("sub")}</div></div></div>
      <form ref={form} action={run} className="am-form" onSubmit={(e) => {
        // A Super Admin invite needs the second confirmation first.
        if (role === "super_admin" && confirm.current?.value !== "1") { e.preventDefault(); setAsking(true); }
      }}>
        <input ref={confirm} type="hidden" name="confirmSuper" defaultValue="" />
        <Field label={ta("fullName")} required><Input name="fullName" autoComplete="off" maxLength={100} defaultValue={state.values?.fullName} /></Field>
        <Field label={ta("email")} hint={ta("emailHint")}><Input name="email" type="email" autoComplete="off" defaultValue={state.values?.email} /></Field>
        <Field label={t("role")} required>
          <Select name="role" value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
            <option value="institution_admin">{t("roleInstitution")}</option>
            <option value="super_admin">{t("roleSuper")}</option>
          </Select>
        </Field>
        {role === "institution_admin" && (
          <Field label={t("institution")} required>
            <Select name="institutionId" defaultValue="">
              <option value="" disabled>{t("pickInstitution")}</option>
              {institutions.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
            </Select>
          </Field>
        )}
        {role === "super_admin" && <Notice tone="wn">{t("superWarning")}</Notice>}
        {state.error && <Notice tone="er">{state.error}</Notice>}
        <Button variant="primary" type="submit" icon={emailMode === "smtp" ? "send" : "link"} loading={pending} block>
          {emailMode === "smtp" ? t("submitEmail") : t("submitLink")}
        </Button>
        <p className="hint">{emailMode === "smtp" ? t("noteEmail") : t("noteLink")}</p>
      </form>

      <ConfirmDialog open={asking} onClose={() => setAsking(false)} tone="wn" icon="shield"
        title={t("superConfirmTitle")} description={t("superConfirmBody")} confirmLabel={t("superConfirm")}
        onConfirm={() => { if (confirm.current) confirm.current.value = "1"; form.current?.requestSubmit(); }} />
      <LinkModal link={shown?.link ?? null} email={shown?.email} loginId={shown?.loginId} name={shown?.name} kind={shown?.kind} onClose={() => setShown(null)} />
    </section>
  );
}

/** One row's actions: new / reset link, deactivate (optional reason), reactivate. Never for oneself. */
export function AdminRowActions({ a }: { a: AdminTarget }) {
  const t = useTranslations("adminMgmt.row");
  const ta = useTranslations("admins");
  const toast = useToast();
  const router = useRouter();
  const [dialog, setDialog] = useState<"link" | "off" | "on" | null>(null);
  const [reason, setReason] = useState("");
  const [shown, setShown] = useState<Shown>(null);

  const makeLink = async (): Promise<string | void> => {
    const fd = new FormData();
    fd.set("userId", a.id);
    const r = await newAdminLink({}, fd);
    if (r.error) return r.error;
    if (r.link) setShown({ link: r.link, email: r.email, loginId: r.loginId, name: r.name, kind: r.kind });
    router.refresh();
  };
  const toggle = (active: boolean) => async (): Promise<string | void> => {
    const r = await setAdminActive({ userId: a.id, active, reason: active ? undefined : reason });
    if (r.error) return r.error;
    if (r.ok) toast.show({ tone: "ok", title: r.ok });
    if (r.warning) toast.show({ tone: "wn", title: r.warning });
    setReason("");
    router.refresh();
  };

  return (
    <div className="am-acts">
      {a.status === "invited" && <Button size="sm" variant="ghost" icon="link" onClick={() => setDialog("link")} aria-label={t("newLinkAria", { name: a.name })}>{t("newLink")}</Button>}
      {a.status === "active" && <>
        <Button size="sm" variant="ghost" icon="key" onClick={() => setDialog("link")} aria-label={t("resetAria", { name: a.name })}>{t("reset")}</Button>
        <Button size="sm" variant="ghost" icon="ban" className="am-off" onClick={() => setDialog("off")} aria-label={t("deactivateAria", { name: a.name })} title={t("deactivate")} />
      </>}
      {a.status === "inactive" && <Button size="sm" variant="ghost" icon="restore" onClick={() => setDialog("on")} aria-label={t("reactivateAria", { name: a.name })}>{t("reactivate")}</Button>}

      <ConfirmDialog open={dialog === "link"} onClose={() => setDialog(null)} onConfirm={makeLink} icon={a.status === "invited" ? "link" : "key"}
        title={a.status === "invited" ? ta("confirmInviteTitle") : ta("confirmResetTitle")} description={ta("confirmBody", { name: a.name })} confirmLabel={ta("makeLink")} />
      <ConfirmDialog open={dialog === "off"} onClose={() => setDialog(null)} onConfirm={toggle(false)} tone="er" icon="ban"
        title={t("offTitle", { name: a.name })} description={a.role === "super_admin" ? t("offBodySuper") : t("offBody")} confirmLabel={t("deactivate")}>
        <Field label={t("reason")} optional hint={t("reasonHint")}>
          <Textarea rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </ConfirmDialog>
      <ConfirmDialog open={dialog === "on"} onClose={() => setDialog(null)} onConfirm={toggle(true)} tone="ok" icon="restore"
        title={t("onTitle", { name: a.name })} description={t("onBody")} confirmLabel={t("reactivate")} />
      <LinkModal link={shown?.link ?? null} email={shown?.email} loginId={shown?.loginId} name={shown?.name} kind={shown?.kind} onClose={() => setShown(null)} />
    </div>
  );
}
