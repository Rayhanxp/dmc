"use client";
import { useActionState, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { addAdmin, newAdminLink, type LinkActionResult } from "@/actions/institutions";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Avatar, EmptyState, Notice } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { ListRow } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import type { LinkType } from "@/lib/auth-links";
import { LinkModal } from "./link-modal";

export type AdminRow = { id: string; name: string; loginId: string | null; email: string | null; status: "pending" | "active" | "inactive" };
type Shown = { link: string; email?: string; loginId?: string; name?: string; kind?: LinkType } | null;

/** Institution page → Admins: list with status, add admin, and one-time invite / reset links (Option A). */
export function AdminsPanel({ institutionId, institutionName, admins, emailMode }: {
  institutionId: string; institutionName: string; admins: AdminRow[]; emailMode: "link" | "smtp";
}) {
  const t = useTranslations("admins");
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [target, setTarget] = useState<AdminRow | null>(null);
  const [shown, setShown] = useState<Shown>(null);
  const [addState, addRun, addPending] = useActionState<LinkActionResult, FormData>(addAdmin, {});

  useEffect(() => {
    if (addState.link) { setAdding(false); setShown({ link: addState.link, email: addState.email, loginId: addState.loginId, name: addState.name, kind: addState.kind }); }
    else if (addState.emailed && addState.ok) { setAdding(false); toast.show({ tone: "ok", title: addState.ok }); }
  }, [addState, toast]);

  const makeLink = async (): Promise<string | void> => {
    if (!target) return;
    const fd = new FormData();
    fd.set("userId", target.id);
    const r = await newAdminLink({}, fd);
    if (r.error) return r.error;
    if (r.link) setShown({ link: r.link, email: r.email, loginId: r.loginId, name: r.name, kind: r.kind });
  };

  const chip = (s: AdminRow["status"]) =>
    s === "pending" ? <Chip tone="wn">{t("statusPending")}</Chip> : s === "active" ? <Chip tone="ok">{t("statusActive")}</Chip> : <Chip tone="nt">{t("statusInactive")}</Chip>;

  return (
    <Card clip>
      <CardHeader title={t("title")} sub={t("subtitle", { name: institutionName })}
        actions={<Button size="sm" icon="adduser" onClick={() => setAdding(true)}>{t("add")}</Button>} />
      {admins.length === 0
        ? <EmptyState icon="users" title={t("empty")} hint={t("emptyHint")} />
        : <div>{admins.map((a) => (
          <ListRow key={a.id} lead={<Avatar name={a.name} />} title={a.name}
            meta={<><span className="mono">{a.loginId ?? "—"}</span>{a.email && <> · {a.email}</>} · {chip(a.status)}</>}
            end={a.status === "inactive" ? null
              : <Button size="sm" icon={a.status === "pending" ? "link" : "key"} onClick={() => setTarget(a)}>
                  {a.status === "pending" ? t("newInviteLink") : t("resetLink")}
                </Button>} />
        ))}</div>}

      <Modal open={adding} onClose={() => setAdding(false)} title={t("addTitle")} description={t("addHint", { name: institutionName })} icon="adduser" tone="pr" busy={addPending}
        footer={<><Button onClick={() => setAdding(false)} disabled={addPending}>{t("cancel")}</Button>
          <Button variant="primary" type="submit" form="add-admin" loading={addPending}>{emailMode === "smtp" ? t("addAndEmail") : t("addAndLink")}</Button></>}>
        <form id="add-admin" action={addRun} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <input type="hidden" name="institutionId" value={institutionId} />
          <Field label={t("fullName")} required><Input name="fullName" autoComplete="off" maxLength={100} defaultValue={addState.values?.fullName} /></Field>
          <Field label={t("email")} hint={t("emailHint")}><Input name="email" type="email" autoComplete="off" defaultValue={addState.values?.email} /></Field>
          {addState.error && <Notice tone="er">{addState.error}</Notice>}
        </form>
      </Modal>

      <ConfirmDialog open={!!target} onClose={() => setTarget(null)} onConfirm={makeLink} icon={target?.status === "pending" ? "link" : "key"}
        title={target?.status === "pending" ? t("confirmInviteTitle") : t("confirmResetTitle")}
        description={t("confirmBody", { name: target?.name ?? "" })}
        confirmLabel={t("makeLink")} />

      <LinkModal link={shown?.link ?? null} email={shown?.email} loginId={shown?.loginId} name={shown?.name} kind={shown?.kind} onClose={() => setShown(null)} />
    </Card>
  );
}
