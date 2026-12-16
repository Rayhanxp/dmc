"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { addCategory, recordEntry, setCategoryActive, voidEntry, type FinanceResult } from "@/actions/finance";
import { Button } from "@/components/ui/button";
import { Field, Input, MoneyInput, Select, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { formatBDTFixed } from "@/lib/money";
import { PAYMENT_METHODS } from "@/lib/payment-methods";
import type { EntryKind } from "@/lib/validators/finance";

// Dialogs of the Income & expenses list (5.4). The server action calls one SECURITY DEFINER function each; a request id
// made when the dialog opens is sent with every retry, so a double click or a resend records the entry once.

const KINDS = ["expense", "income"] as const;

export type CategoryOption = { id: string; kind: EntryKind; code: string | null; name: string | null; active: boolean };

export function useCategoryLabel() {
  const t = useTranslations("finance.cat");
  return (c: { kind: EntryKind; code: string | null; name: string | null }) => (c.code ? t(`${c.kind}.${c.code}` as never) : c.name ?? "");
}

/** Add an expense or other income. `side` "sa": an expense paid by head office for `inst`. */
export function AddEntryButton({ kind, side, inst, categories, today, cap, primary, autoOpen }: {
  kind: EntryKind; side: "ia" | "sa"; inst?: string; categories: CategoryOption[]; today: string; cap?: string; primary?: boolean;
  /** Open the dialog once on arrival (the dashboard's "Add expense" links here with ?add=expense); the query is then removed. */
  autoOpen?: boolean;
}) {
  const t = useTranslations("finance.add");
  const tm = useTranslations("collect.method");
  const tc = useTranslations("common");
  const label = useCategoryLabel();
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<FinanceResult>({});
  const [f, setF] = useState({ categoryId: "", amount: "", date: today, method: "", note: "", requestId: "" });
  const opts = categories.filter((c) => c.kind === kind && c.active);
  const variant = kind === "income" ? "income" : side === "sa" ? "hq" : "expense";

  function start() {
    setF({ categoryId: "", amount: "", date: today, method: "", note: "", requestId: crypto.randomUUID() });
    setRes({}); setOpen(true);
  }
  useEffect(() => {
    if (!autoOpen) return;
    start();
    const url = new URL(window.location.href);
    url.searchParams.delete("add");
    router.replace(url.pathname + url.search, { scroll: false });
    // once, on arrival only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function submit() {
    if (busy) return;
    setBusy(true); setRes({});
    try {
      const r = await recordEntry({ kind, ...f, inst: side === "sa" ? inst : undefined });
      if (r.error) { setRes(r); return; }
      if (r.ok) toast.show({ tone: "ok", title: r.ok });
      setOpen(false);
      router.refresh();
    } catch (e) {
      console.error(e);
      setRes({ error: tc("genericError") as FinanceResult["error"] });
    } finally { setBusy(false); }
  }
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const formId = `entry-${variant}`;

  return (
    <>
      <Button variant={primary ? "primary" : "secondary"} icon="plus" onClick={start} aria-haspopup="dialog">{t(`${variant}.button`)}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} icon={kind === "income" ? "plus" : "receipt"} tone={kind === "income" ? "ok" : side === "sa" ? "wn" : "pr"}
        title={t(`${variant}.title`)} description={t(`${variant}.sub`)} initialFocus={`#${formId}-cat`}
        footer={<><Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          <Button variant="primary" type="submit" form={formId} loading={busy}>{t("save")}</Button></>}>
        <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} className="stack16">
          {res.error && <Notice tone="er">{res.error}</Notice>}
          <Field label={t("category")} required error={res.fields?.categoryId} id={`${formId}-cat`}
            hint={opts.length ? undefined : t("noCategories")}>
            <Select value={f.categoryId} onChange={set("categoryId")}>
              <option value="">{t("pickCategory")}</option>
              {opts.map((c) => <option key={c.id} value={c.id}>{label(c)}</option>)}
            </Select>
          </Field>
          <div className="fe-2">
            <Field label={t("amount")} required error={res.fields?.amount}
              hint={kind === "expense" && side === "ia" && cap !== undefined ? t("capHint", { cap: formatBDTFixed(cap) }) : undefined}>
              <MoneyInput value={f.amount} onChange={set("amount")} />
            </Field>
            <Field label={t("date")} required error={res.fields?.date}>
              <Input type="date" value={f.date} max={today} onChange={set("date")} />
            </Field>
          </div>
          {kind === "expense" && (
            <Field label={t("method")} optional error={res.fields?.method}>
              <Select value={f.method} onChange={set("method")}>
                <option value="">{t("methodNone")}</option>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{tm(m)}</option>)}
              </Select>
            </Field>
          )}
          <Field label={t("note")} optional error={res.fields?.note}>
            <Textarea value={f.note} onChange={set("note")} maxLength={200} rows={2} />
          </Field>
          <div className="tx"><Icon name="info" /><span>{t(`${variant}.rule`)}</span></div>
        </form>
      </Modal>
    </>
  );
}

/** Void one entry with a written reason (10–300). The row stays, struck through, with the reason. */
export function VoidEntryButton({ entry, inst }: {
  entry: { id: string; kind: EntryKind; amount: string; category: string }; inst?: string;
}) {
  const t = useTranslations("finance.void");
  const tc = useTranslations("common");
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<FinanceResult>({});
  const short = reason.trim().length < 10;
  const id = `void-${entry.id}`;

  async function submit() {
    if (busy) return;
    setBusy(true); setRes({});
    try {
      const r = await voidEntry({ kind: entry.kind, id: entry.id, reason: reason.trim(), inst });
      if (r.error) { setRes(r); return; }
      if (r.ok) toast.show({ tone: "ok", title: r.ok });
      setOpen(false);
      router.refresh();
    } catch (e) {
      console.error(e);
      setRes({ error: tc("genericError") as FinanceResult["error"] });
    } finally { setBusy(false); }
  }

  return (
    <>
      <button type="button" className="lnk fe-void" onClick={() => { setReason(""); setRes({}); setOpen(true); }} aria-haspopup="dialog"
        aria-label={t("aria", { category: entry.category, amount: formatBDTFixed(entry.amount) })}>{t("button")}</button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={busy} icon="warn" tone="er"
        title={t(entry.kind === "income" ? "titleIncome" : "titleExpense")} description={t("sub", { category: entry.category, amount: formatBDTFixed(entry.amount) })}
        initialFocus={`#${id}`}
        footer={<><Button onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</Button>
          <Button variant="danger-solid" type="submit" form={`${id}-form`} loading={busy} disabled={short}>{t("confirm")}</Button></>}>
        <form id={`${id}-form`} noValidate onSubmit={(e) => { e.preventDefault(); if (!short) void submit(); }} className="stack16">
          {res.error && <Notice tone="er">{res.error}</Notice>}
          <Field label={t("reason")} required error={res.fields?.reason} hint={t("reasonHint", { n: reason.trim().length })} id={id}>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={3} autoComplete="off" />
          </Field>
          <div className="tx"><Icon name="info" /><span>{t("note")}</span></div>
        </form>
      </Modal>
    </>
  );
}

/** The institution's categories: add one, deactivate / reactivate (never deleted; old entries keep theirs). */
export function CategoriesButton({ categories, inst }: { categories: CategoryOption[]; inst?: string }) {
  const t = useTranslations("finance.categories");
  const tc = useTranslations("common");
  const label = useCategoryLabel();
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<EntryKind>("expense");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [res, setRes] = useState<FinanceResult>({});

  async function run(key: string, fn: () => Promise<FinanceResult>, after?: () => void) {
    if (busy) return;
    setBusy(key); setRes({});
    try {
      const r = await fn();
      if (r.error) { setRes(r); return; }
      if (r.ok) toast.show({ tone: "ok", title: r.ok });
      after?.();
      router.refresh();
    } catch (e) {
      console.error(e);
      setRes({ error: tc("genericError") as FinanceResult["error"] });
    } finally { setBusy(null); }
  }
  const list = categories.filter((c) => c.kind === kind);

  return (
    <>
      <Button icon="settings" onClick={() => { setRes({}); setName(""); setOpen(true); }} aria-haspopup="dialog">{t("button")}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} busy={!!busy} icon="settings" title={t("title")} description={t("sub")}
        footer={<Button onClick={() => setOpen(false)} disabled={!!busy}>{tc("close")}</Button>}>
        <div className="stack16">
          <nav className="seg full" aria-label={t("kindAria")}>
            {KINDS.map((k) => (
              <button key={k} type="button" className={kind === k ? "on" : ""} aria-pressed={kind === k} onClick={() => { setKind(k); setRes({}); }}>{t(`kind.${k}`)}</button>
            ))}
          </nav>
          {res.error && <Notice tone="er">{res.error}</Notice>}
          <form noValidate className="fe-catadd" onSubmit={(e) => { e.preventDefault(); void run("add", () => addCategory({ kind, name, inst }), () => setName("")); }}>
            <Field label={t("newName")} error={res.fields?.name}>
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" />
            </Field>
            <Button type="submit" icon="plus" loading={busy === "add"} disabled={name.trim().length < 2}>{t("add")}</Button>
          </form>
          <ul className="fe-cats" aria-label={t(`kind.${kind}`)}>
            {list.map((c) => (
              <li key={c.id} className={c.active ? "" : "off"}>
                <span>{label(c)}{!c.code && <span className="hint"> · {t("custom")}</span>}</span>
                <Button size="sm" variant="ghost" loading={busy === c.id}
                  aria-label={t(c.active ? "deactivateAria" : "activateAria", { name: label(c) })}
                  onClick={() => void run(c.id, () => setCategoryActive({ id: c.id, active: !c.active, inst }))}>
                  {t(c.active ? "deactivate" : "activate")}
                </Button>
              </li>
            ))}
          </ul>
          <div className="tx"><Icon name="info" /><span>{t("rule")}</span></div>
        </div>
      </Modal>
    </>
  );
}
