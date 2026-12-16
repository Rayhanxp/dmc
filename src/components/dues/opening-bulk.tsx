"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { addOpenings, loadOpeningCandidates, previewOpenings, type DuesResult, type OpeningCandidate, type OpeningPreview } from "@/actions/dues";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Field, Input, MoneyInput, Select, Textarea } from "@/components/ui/field";
import { Notice, PageHeader } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { className } from "@/components/school/class-name";
import type { Locale } from "@/i18n/config";
import { formatBDTFixed } from "@/lib/money";
import { parseOpeningCsv, type CsvRow } from "@/lib/csv-rows";
import type { StudentStatus } from "@/lib/validators/students";

// Many "Previous balance" entries at once (`/dues/opening`, 024). Two ways to fill the rows: a class's students as a
// table (type an amount next to each), or a pasted / uploaded CSV (student ID, amount, optional note). Then: Check →
// SQL flags every row (unknown student, duplicate, bad amount, already has one) → fix → one common note → an explicit
// Confirm. All or nothing; the confirm repeats the preview total and one request id, so a retry never adds twice.

type Cls = { id: string; name: string; name_bn: string | null };
const MAX = 500;
const TONE: Record<StudentStatus, "ok" | "nt" | "pr"> = { active: "ok", inactive: "nt", graduated: "pr" };
/** Dev previews only. */
export type OpeningSample = { mode: "class" | "csv"; students?: OpeningCandidate[]; amounts?: Record<string, string>; csv?: string; note?: string; preview?: OpeningPreview };

export function OpeningBulk({ classes, sections, sample }: { classes: Cls[]; sections: string[]; sample?: OpeningSample }) {
  const t = useTranslations("dues.opening");
  const te = useTranslations("dues.opening.rowError");
  const ts = useTranslations("students.status");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const toast = useToast();
  const router = useRouter();
  const [mode, setMode] = useState<"class" | "csv">(sample?.mode ?? "class");
  const [cls, setCls] = useState({ classId: "", section: "" });
  const [students, setStudents] = useState<OpeningCandidate[] | null>(sample?.students ?? null);
  const [amounts, setAmounts] = useState<Record<string, { amount: string; note: string }>>(
    Object.fromEntries(Object.entries(sample?.amounts ?? {}).map(([k, v]) => [k, { amount: v, note: "" }])));
  const [csv, setCsv] = useState(sample?.csv ?? "");
  const [note, setNote] = useState(sample?.note ?? "");
  const [preview, setPreview] = useState<OpeningPreview | null>(null);
  useEffect(() => { if (sample?.preview) setPreview(sample.preview); }, [sample]);
  const [sure, setSure] = useState(false);
  const [requestId, setRequestId] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<DuesResult>({});
  const drop = () => { setPreview(null); setSure(false); setRes({}); };
  const fail = (e: unknown) => { console.error(e); setRes({ error: tc("genericError") as DuesResult["error"] }); };

  async function loadClass() {
    if (!cls.classId) return;
    setBusy(true); drop(); setStudents(null);
    try {
      const r = await loadOpeningCandidates({ classId: cls.classId, section: cls.section || undefined });
      if (r.error) setRes(r); else { setStudents(r.students ?? []); setAmounts({}); }
    } catch (e) { fail(e); } finally { setBusy(false); }
  }

  const rows: CsvRow[] = mode === "class"
    ? (students ?? []).filter((s) => !s.hasOpening && amounts[s.id]?.amount.trim())
        .map((s) => ({ code: s.code, amount: amounts[s.id].amount, ...(amounts[s.id].note.trim() ? { note: amounts[s.id].note } : {}) }))
    : parseOpeningCsv(csv).rows;
  const tooMany = rows.length > MAX;

  async function check() {
    setBusy(true); drop();
    try {
      const r = await previewOpenings({ rows });
      if (r.error) { setRes(r); return; }
      setPreview(r.preview ?? null); setRequestId(crypto.randomUUID());
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function confirm() {
    if (!preview) return;
    setBusy(true); setRes({});
    try {
      const r = await addOpenings({ rows, note, total: preview.total, requestId });
      if (r.error) { setRes(r); if (r.stale) setPreview(null); return; }
      if (r.ok) toast.show({ tone: "ok", title: r.ok });
      setPreview(null); setSure(false); setCsv(""); setAmounts({});
      if (mode === "class") await loadClass();
      router.refresh();
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function readFile(f: File | undefined) {
    if (!f) return;
    if (f.size > 512 * 1024) { setRes({ error: t("fileTooBig") as DuesResult["error"] }); return; }
    setCsv(await f.text()); drop();
  }

  const f = res.fields ?? {};
  const can = !!preview && preview.errors === 0 && preview.ok > 0 && note.trim().length >= 3 && sure;
  return (
    <>
      <p className="crumb"><Link href="/dues" className="lnk">{t("back")}</Link></p>
      <PageHeader title={t("title")} sub={t("sub")} />
      {res.error && <Notice tone="er">{res.error}</Notice>}

      <section className="cd ob-card" aria-label={t("step1")}>
        <div className="hd"><h2 className="ch1">{t("step1")}</h2>
          <nav className="seg" aria-label={t("modeAria")}>
            <button type="button" className={mode === "class" ? "on" : ""} aria-pressed={mode === "class"} onClick={() => { setMode("class"); drop(); }}>{t("modeClass")}</button>
            <button type="button" className={mode === "csv" ? "on" : ""} aria-pressed={mode === "csv"} onClick={() => { setMode("csv"); drop(); }}>{t("modeCsv")}</button>
          </nav>
        </div>

        {mode === "class" ? (
          <div className="pad stack16">
            <form className="rp-form ob-pick" onSubmit={(e) => { e.preventDefault(); void loadClass(); }}>
              <Field label={t("class")} required>
                <Select value={cls.classId} onChange={(e) => setCls({ ...cls, classId: e.target.value })} disabled={busy}>
                  <option value="">{t("pickClass")}</option>
                  {classes.map((c) => <option key={c.id} value={c.id}>{className(c, locale)}</option>)}
                </Select>
              </Field>
              <Field label={t("section")} optional>
                <Select value={cls.section} onChange={(e) => setCls({ ...cls, section: e.target.value })} disabled={busy}>
                  <option value="">{t("allSections")}</option>
                  {sections.map((s) => <option key={s} value={s}>{s}</option>)}
                </Select>
              </Field>
              <Button type="submit" loading={busy && !students} disabled={!cls.classId}>{t("load")}</Button>
            </form>
            {students && (students.length === 0 ? <p className="hint">{t("noStudents")}</p> : (
              <div className="ob-scroll">
                <table className="t ob-tbl">
                  <caption className="sr-only">{t("tableCaption")}</caption>
                  <thead><tr><th scope="col">{t("colStudent")}</th><th scope="col">{t("colAmount")}</th><th scope="col">{t("colNote")}</th></tr></thead>
                  <tbody>
                    {students.map((s) => (
                      <tr key={s.id} className={s.hasOpening ? "is-off" : ""}>
                        <th scope="row"><b>{s.name}</b> {s.status !== "active" && <Chip tone={TONE[s.status]}>{ts(s.status)}</Chip>}
                          <div className="hint num">{[s.code, s.section, s.roll ? t("roll", { r: s.roll }) : null].filter(Boolean).join(" · ")}</div></th>
                        {s.hasOpening ? <td colSpan={2}><span className="hint">{t("hasOpening")}</span></td> : <>
                          <td><MoneyInput value={amounts[s.id]?.amount ?? ""} maxLength={11} aria-label={t("amountFor", { name: s.name })} disabled={busy}
                            onChange={(e) => { setAmounts({ ...amounts, [s.id]: { amount: e.target.value, note: amounts[s.id]?.note ?? "" } }); drop(); }} /></td>
                          <td><Input value={amounts[s.id]?.note ?? ""} maxLength={300} placeholder={t("notePh")} aria-label={t("noteFor", { name: s.name })} disabled={busy}
                            onChange={(e) => { setAmounts({ ...amounts, [s.id]: { amount: amounts[s.id]?.amount ?? "", note: e.target.value } }); drop(); }} /></td>
                        </>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        ) : (
          <div className="pad stack16">
            <div className="infob" role="note"><Icon name="info" /><span>{t("csvHelp")}</span></div>
            <Field label={t("csvLabel")} hint={t("csvHint", { max: MAX })}>
              <Textarea value={csv} onChange={(e) => { setCsv(e.target.value); drop(); }} rows={8} className="num" spellCheck={false} disabled={busy}
                placeholder={t("csvPlaceholder")} />
            </Field>
            <label className="bt ob-file"><Icon name="upload" /><span>{t("upload")}</span>
              <input type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
          </div>
        )}
        <div className="ob-foot">
          <span className="hint">{tooMany ? t("tooMany", { n: rows.length, max: MAX }) : t("rowsReady", { count: rows.length })}</span>
          <Button variant="primary" onClick={() => void check()} loading={busy && !!rows.length && !preview} disabled={!rows.length || tooMany || busy}>{t("check")}</Button>
        </div>
      </section>

      {preview && (
        <section className="cd ob-card" aria-label={t("step2")} aria-live="polite">
          <div className="hd"><h2 className="ch1">{t("step2")}</h2>
            <span className="hint">{t("summary", { ok: preview.ok, errors: preview.errors, total: formatBDTFixed(preview.total) })}</span></div>
          {preview.errors > 0 && <div className="pad-x"><Notice tone="er">{t("fixFirst", { count: preview.errors })}</Notice></div>}
          <div className="ob-scroll">
            <table className="t ob-tbl">
              <caption className="sr-only">{t("previewCaption")}</caption>
              <thead><tr><th scope="col" className="num">#</th><th scope="col">{t("colStudent")}</th><th scope="col" className="ta-r">{t("colAmount")}</th>
                <th scope="col">{t("colNote")}</th><th scope="col">{t("colCheck")}</th></tr></thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.line} className={r.error ? "is-err" : ""}>
                    <td className="num hint ob-line">{r.line}</td>
                    <th scope="row">{r.name ? <><b>{r.name}</b> {r.status && r.status !== "active" && <Chip tone={TONE[r.status]}>{ts(r.status)}</Chip>}</> : <span className="hint">—</span>}
                      <div className="hint num">{r.code ?? "—"}</div></th>
                    <td className="ta-r num nw ob-amt">{r.amount ? formatBDTFixed(r.amount) : "—"}</td>
                    <td>{r.note ?? <span className="hint">{t("commonNote")}</span>}</td>
                    <td>{r.error ? <Chip tone="er">{te(r.error)}</Chip> : <Chip tone="ok">{t("rowOk")}</Chip>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.errors === 0 && (
            <div className="pad stack16">
              <Field label={t("note")} required error={f.note} hint={t("noteHint")}>
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} disabled={busy} />
              </Field>
              <label className="ob-sure"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} disabled={busy} />
                <span>{t("sure", { count: preview.ok, total: formatBDTFixed(preview.total) })}</span></label>
              <div className="ob-foot">
                <span className="tx"><Icon name="info" /><span>{t("rules")}</span></span>
                <Button variant="primary" onClick={() => void confirm()} loading={busy} disabled={!can}>{t("confirm", { count: preview.ok, total: formatBDTFixed(preview.total) })}</Button>
              </div>
            </div>
          )}
        </section>
      )}
    </>
  );
}
