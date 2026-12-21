"use client";
import { useEffect, useState } from "react";
import { formatStudentNo } from "@/lib/student-no";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { previewImport, runImport, type ImportPreview, type ImportResult } from "@/actions/student-import";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Field, Textarea } from "@/components/ui/field";
import { Notice, PageHeader } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { className } from "@/components/school/class-name";
import { formatMonth } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import { formatBDTFixed } from "@/lib/money";
import { MAX_ROWS, parseImportCsv, templateCsv, TEMPLATE_COLUMNS } from "@/lib/student-import-csv";

// Existing-students import (`/students/import`, 028). Paste or upload a CSV (header row required; template below) →
// Check: SQL flags every row → fix → (fees from past months: the months and total are shown and need a tick) → one
// explicit Confirm. All or nothing, one request id (= import batch id); students already there are skipped.

type Cls = { id: string; name: string; name_bn: string | null };
/** Dev previews only. */
export type ImportSample = { csv: string; preview?: ImportPreview };

const ym = (d: string) => d.slice(0, 7);

export function StudentImport({ classes, sample }: { classes: Cls[]; sample?: ImportSample }) {
  const t = useTranslations("students.import");
  const te = useTranslations("students.import.rowError");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const toast = useToast();
  const router = useRouter();
  const [csv, setCsv] = useState(sample?.csv ?? "");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  useEffect(() => { if (sample?.preview) setPreview(sample.preview); }, [sample]);
  const [note, setNote] = useState(() => t("defaultNote"));
  const [pastOk, setPastOk] = useState(false);
  const [sure, setSure] = useState(false);
  const [requestId, setRequestId] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ImportResult>({});
  const drop = () => { setPreview(null); setPastOk(false); setSure(false); setRes({}); };
  const fail = (e: unknown) => { console.error(e); setRes({ error: tc("genericError") as ImportResult["error"] }); };

  const parsed = parseImportCsv(csv);
  const rows = parsed.rows;
  const tooMany = rows.length > MAX_ROWS;
  const headerProblem = !parsed.empty && parsed.missing.length > 0;

  async function check() {
    setBusy(true); drop();
    try {
      const r = await previewImport({ rows });
      if (r.error) { setRes(r); return; }
      setPreview(r.preview ?? null); setRequestId(crypto.randomUUID());
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function confirm() {
    if (!preview) return;
    setBusy(true); setRes({});
    try {
      const r = await runImport({ rows, note, total: preview.total, pastOk, requestId });
      if (r.error) { setRes(r); if (r.stale) setPreview(null); return; }
      if (r.ok) {
        const ids = r.done?.firstNo && r.done.lastNo ? ` ${t("idRange", { first: formatStudentNo(r.done.firstNo), last: formatStudentNo(r.done.lastNo) })}` : "";
        toast.show({ tone: "ok", title: r.ok }); setRes({ ok: `${r.ok}${ids}` as ImportResult["ok"] });
      }
      setPreview(null); setSure(false); setPastOk(false); setCsv("");
      router.refresh();
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function readFile(f: File | undefined) {
    if (!f) return;
    if (f.size > 1024 * 1024) { setRes({ error: t("fileTooBig") as ImportResult["error"] }); return; }
    setCsv(await f.text()); drop();
  }
  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([templateCsv()], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "students-import-template.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  const past = !!preview && preview.pastRows > 0;
  const hasOpening = !!preview && preview.opening !== "0.00";
  const can = !!preview && preview.errors === 0 && preview.new > 0 && sure && (!past || pastOk) && (!hasOpening || note.trim().length >= 3);
  const month = (d: string | null) => (d ? formatMonth(ym(d), locale) : "—");
  return (
    <>
      <p className="crumb"><Link href="/students" className="lnk">{t("back")}</Link></p>
      <PageHeader title={t("title")} sub={t("sub")} />
      {res.error && <Notice tone="er">{res.error}</Notice>}
      {res.ok && <Notice tone="ok" action={<Link href="/students" className="lnk">{t("toStudents")}</Link>}>{res.ok}</Notice>}

      <section className="cd ob-card" aria-label={t("step1")}>
        <div className="hd"><h2 className="ch1">{t("step1")}</h2>
          <Button icon="download" onClick={downloadTemplate}>{t("template")}</Button>
        </div>
        <div className="pad stack16">
          <div className="infob" role="note"><Icon name="info" /><div className="stack8">
            <span>{t("help1")}</span>
            <span>{t("help2")}</span>
            <span>{t("help3")}</span>
          </div></div>
          <details className="si-cols">
            <summary className="lnk">{t("columnsTitle")}</summary>
            <dl className="si-dl">
              {TEMPLATE_COLUMNS.map((c) => (
                <div key={c}><dt className="num">{c}</dt><dd>{t(`col.${c}`)}</dd></div>
              ))}
            </dl>
            {classes.length > 0 && <p className="hint">{t("classNames", { names: classes.map((c) => className(c, locale)).join(", ") })}</p>}
          </details>
          <Field label={t("csvLabel")} hint={t("csvHint", { max: MAX_ROWS })}>
            <Textarea value={csv} onChange={(e) => { setCsv(e.target.value); drop(); }} rows={8} className="num" spellCheck={false} disabled={busy}
              placeholder={TEMPLATE_COLUMNS.join(",")} />
          </Field>
          <label className="bt ob-file"><Icon name="upload" /><span>{t("upload")}</span>
            <input type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
          {headerProblem && <Notice tone="er">{t("missingColumns", { cols: parsed.missing.map((m) => t(`field.${m}`)).join(", ") })}</Notice>}
          {parsed.unknown.length > 0 && !headerProblem && <p className="hint">{t("unknownColumns", { cols: parsed.unknown.join(", ") })}</p>}
          {parsed.ignored.length > 0 && <Notice tone="wn">{t("ignoredColumns", { cols: parsed.ignored.join(", ") })}</Notice>}
        </div>
        <div className="ob-foot">
          <span className="hint">{tooMany ? t("tooMany", { n: rows.length, max: MAX_ROWS }) : t("rowsReady", { count: rows.length })}</span>
          <Button variant="primary" onClick={() => void check()} loading={busy && !preview} disabled={!rows.length || tooMany || headerProblem || busy}>{t("check")}</Button>
        </div>
      </section>

      {preview && (
        <section className="cd ob-card" aria-label={t("step2")} aria-live="polite">
          <div className="hd"><h2 className="ch1">{t("step2")}</h2>
            <span className="hint">{t("summary", { new: preview.new, existing: preview.existing, errors: preview.errors })}</span></div>
          {preview.errors > 0 && <div className="pad-x"><Notice tone="er">{t("fixFirst", { count: preview.errors })}</Notice></div>}
          {preview.unkeyed > 0 && <div className="pad-x"><Notice tone="wn">{t("unkeyed", { count: preview.unkeyed })}</Notice></div>}
          <div className="ob-scroll">
            <table className="t ob-tbl si-tbl">
              <caption className="sr-only">{t("previewCaption")}</caption>
              <thead><tr><th scope="col" className="num">#</th><th scope="col">{t("colStudent")}</th><th scope="col">{t("colClass")}</th>
                <th scope="col">{t("colFeeStart")}</th><th scope="col" className="ta-r">{t("colPerMonth")}</th>
                <th scope="col" className="ta-r">{t("colBalance")}</th><th scope="col">{t("colCheck")}</th></tr></thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.line} className={r.error ? "is-err" : r.existing ? "is-off" : ""}>
                    <td className="num hint ob-line">{r.line}</td>
                    <th scope="row">{r.name ? <b>{r.name}</b> : <span className="hint">—</span>}
                      <div className="hint">{[r.existing ? t("alreadyThere") : null, r.fatherName ? t("fatherShort", { name: r.fatherName }) : null,
                        r.code ? t("oldNoShort", { n: r.code }) : null].filter(Boolean).join(" · ")}</div>
                      {(r.studentPhone || r.phone) && <div className="hint num">{[r.studentPhone, r.phone].filter(Boolean).join(" · ")}</div>}
                      {r.unkeyed && !r.error && !r.existing && <div className="hint wn-t">{t("unkeyedRow")}</div>}</th>
                    <td>{r.classId ? className({ name: r.className ?? "", name_bn: r.classNameBn }, locale) : <span className="hint">—</span>}</td>
                    <td className="num nw">{month(r.feeStart)}{r.pastMonths > 0 && !r.existing && !r.error && <div className="hint">{t("pastBadge", { count: r.pastMonths })}</div>}</td>
                    <td className="ta-r num nw ob-amt">{r.perMonth && r.perMonth !== "0.00" ? formatBDTFixed(r.perMonth) : "—"}</td>
                    <td className="ta-r num nw">{r.previousBalance ? formatBDTFixed(r.previousBalance) : "—"}</td>
                    <td>{r.error ? <Chip tone="er">{te(r.error)}</Chip> : r.existing ? <Chip tone="nt">{t("skip")}</Chip> : <Chip tone="ok">{t("rowNew")}</Chip>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.errors === 0 && (
            <div className="pad stack16">
              {preview.new === 0 ? <Notice tone="ok">{t("nothingNew", { existing: preview.existing })}</Notice> : <>
                <dl className="si-sum">
                  <div><dt>{t("sumNew")}</dt><dd className="num">{preview.new}</dd></div>
                  <div><dt>{t("sumCharges")}</dt><dd className="num">{formatBDTFixed(preview.charges)}</dd></div>
                  <div><dt>{t("sumOpening")}</dt><dd className="num">{formatBDTFixed(preview.opening)}</dd></div>
                  <div><dt>{t("sumTotal")}</dt><dd className="num"><b>{formatBDTFixed(preview.total)}</b></dd></div>
                </dl>
                {past && (
                  <div className="stack8">
                    <Notice tone="wn">{t("pastWarn", { rows: preview.pastRows, from: month(preview.pastFrom), to: month(preview.pastTo), total: formatBDTFixed(preview.pastTotal) })}</Notice>
                    <label className="ob-sure"><input type="checkbox" checked={pastOk} onChange={(e) => setPastOk(e.target.checked)} disabled={busy} />
                      <span>{t("pastTick", { from: month(preview.pastFrom), to: month(preview.pastTo), total: formatBDTFixed(preview.pastTotal) })}</span></label>
                  </div>
                )}
                {hasOpening && (
                  <Field label={t("note")} required error={res.fields?.note} hint={t("noteHint")}>
                    <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} disabled={busy} />
                  </Field>
                )}
                <label className="ob-sure"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} disabled={busy} />
                  <span>{t("sure", { count: preview.new, existing: preview.existing })}</span></label>
                <div className="ob-foot">
                  <span className="tx"><Icon name="info" /><span>{t("rules")}</span></span>
                  <Button variant="primary" onClick={() => void confirm()} loading={busy} disabled={!can}>{t("confirm", { count: preview.new })}</Button>
                </div>
              </>}
            </div>
          )}
        </section>
      )}
    </>
  );
}
