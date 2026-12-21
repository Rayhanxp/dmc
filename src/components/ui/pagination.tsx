import { useTranslations } from "next-intl";
import Link from "next/link";
import { Icon } from "./icons";

/**
 * Link-based pagination (works without JS, keeps other query params).
 * `params` are the current search params; only `page` (or `pageParam`, when a page has two lists) is changed.
 */
export function Pagination({ page, pageCount, total, basePath, params = {}, pageParam = "page" }: {
  page: number; pageCount: number; total?: number; basePath: string; params?: Record<string, string | undefined>; pageParam?: string;
}) {
  const t = useTranslations("ui");
  if (pageCount <= 1) return null;
  const href = (p: number) => {
    const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1] && e[0] !== pageParam));
    if (p > 1) q.set(pageParam, String(p));
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const pages = Array.from(new Set([1, page - 1, page, page + 1, pageCount])).filter((p) => p >= 1 && p <= pageCount).sort((a, b) => a - b);
  return (
    <nav className="pgn" aria-label={t("pagination")}>
      <span className="hint">{t("pageOf", { page, count: pageCount })}{total !== undefined && ` · ${t("totalCount", { total })}`}</span>
      <div className="pages">
        {page > 1 ? <Link className="bt n" href={href(page - 1)} aria-label={t("prevPage")}><Icon name="chevleft" /></Link>
          : <span className="bt n" aria-disabled="true"><Icon name="chevleft" /></span>}
        {pages.map((p, i) => (
          <span key={p} style={{ display: "contents" }}>
            {i > 0 && p - pages[i - 1] > 1 && <span className="hint" style={{ alignSelf: "center" }}>…</span>}
            <Link className={`bt n ${p === page ? "p" : ""}`} href={href(p)} aria-current={p === page ? "page" : undefined}>{p}</Link>
          </span>
        ))}
        {page < pageCount ? <Link className="bt n" href={href(page + 1)} aria-label={t("nextPage")}><Icon name="chevright" /></Link>
          : <span className="bt n" aria-disabled="true"><Icon name="chevright" /></span>}
      </div>
    </nav>
  );
}
