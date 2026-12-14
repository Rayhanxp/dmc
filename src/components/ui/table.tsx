import { useTranslations } from "next-intl";
import type { CSSProperties, ReactNode } from "react";
import { EmptyState, Notice, Skeleton } from "./feedback";
import type { IconName } from "./icons";

export type Column<T> = {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: "left" | "right" | "center";
  /** Row header cell (<th scope="row">) – usually the name column. */
  rowHeader?: boolean;
  width?: number | string;
};

type State =
  | { kind: "ready" }
  | { kind: "loading"; rows?: number }
  | { kind: "error"; message: ReactNode; action?: ReactNode }
  | { kind: "empty"; title: ReactNode; hint?: ReactNode; icon?: IconName; action?: ReactNode };

/**
 * Data table: sticky header (when maxHeight is set), hover rows, optional tfoot totals,
 * loading / empty / error states, and a card list on phones (`mobile`) instead of a sideways-scrolling table.
 * Totals must come from SQL (NUMERIC strings), never summed here.
 */
export function DataTable<T>({ caption, columns, rows, rowKey, footer, state = { kind: "ready" }, mobile, maxHeight, rowClass }: {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  footer?: ReactNode[];
  state?: State;
  mobile?: (row: T) => ReactNode;
  maxHeight?: number;
  rowClass?: (row: T) => string | undefined;
}) {
  const tc = useTranslations("common");
  const st = state.kind === "ready" && rows.length === 0 ? null : state;
  if (st?.kind === "error") return <div style={{ padding: 16 }}><Notice tone="er" action={st.action}>{st.message}</Notice></div>;
  if (st?.kind === "empty") return <EmptyState icon={st.icon} title={st.title} hint={st.hint} action={st.action} />;
  if (state.kind === "ready" && rows.length === 0) return <EmptyState title={tc("nothingFound")} />;

  const loading = st?.kind === "loading";
  const al = (c: Column<T>) => (c.align === "right" ? "r" : c.align === "center" ? "c" : undefined);
  const wrapStyle = maxHeight ? ({ "--tw-h": `${maxHeight}px` } as CSSProperties) : undefined;

  return (
    <>
      <div className={`tw ${maxHeight ? "sticky" : ""} ${mobile ? "cards" : ""}`} style={wrapStyle} aria-busy={loading || undefined}>
        <table className="t">
          <caption className="sr-only">{caption}</caption>
          <thead><tr>{columns.map((c) => <th key={c.key} scope="col" className={al(c)} style={{ width: c.width }}>{c.header}</th>)}</tr></thead>
          <tbody>
            {loading
              ? Array.from({ length: st.rows ?? 5 }, (_, i) => (
                <tr key={i}>{columns.map((c) => <td key={c.key} className={al(c)}><Skeleton w={c.align === "right" ? 72 : "70%"} /></td>)}</tr>
              ))
              : rows.map((r) => (
                <tr key={rowKey(r)} className={rowClass?.(r)}>
                  {columns.map((c) => c.rowHeader
                    ? <th key={c.key} scope="row" className={al(c)}>{c.cell(r)}</th>
                    : <td key={c.key} className={al(c)}>{c.cell(r)}</td>)}
                </tr>
              ))}
          </tbody>
          {footer && !loading && (
            <tfoot><tr>{footer.map((f, i) => <td key={i} className={al(columns[i] ?? ({} as Column<T>))}>{f}</td>)}</tr></tfoot>
          )}
        </table>
      </div>
      {mobile && (
        <div className="tcards" aria-busy={loading || undefined}>
          {loading
            ? Array.from({ length: 4 }, (_, i) => <div key={i} className="li"><div className="m"><Skeleton w="60%" /><Skeleton w="40%" h={12} style={{ marginTop: 6 }} /></div><Skeleton w={64} /></div>)
            : rows.map((r) => <div key={rowKey(r)}>{mobile(r)}</div>)}
        </div>
      )}
    </>
  );
}

/** One row of the phone list (`.li`): title + meta on the left, amount/status on the right. */
export function ListRow({ title, meta, end, lead }: { title: ReactNode; meta?: ReactNode; end?: ReactNode; lead?: ReactNode }) {
  return <div className="li">{lead}<div className="m"><b>{title}</b>{meta && <span>{meta}</span>}</div>{end && <div className="a num">{end}</div>}</div>;
}
