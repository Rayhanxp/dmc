import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";

/** Skeleton block for loading states. */
export function Skeleton({ w = "100%", h = 14, r, style }: { w?: number | string; h?: number | string; r?: number; style?: React.CSSProperties }) {
  return <span className="sk" aria-hidden style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

/** Empty state: icon tile, title, hint, optional action. */
export function EmptyState({ icon = "inbox", title, hint, action }: { icon?: IconName; title: ReactNode; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="ei"><Icon name={icon} /></div>
      <b>{title}</b>
      {hint && <div>{hint}</div>}
      {action}
    </div>
  );
}

/** Inline message (form result, error with retry). */
export function Notice({ tone, children, action }: { tone: "ok" | "er" | "wn"; children: ReactNode; action?: ReactNode }) {
  const icon: IconName = tone === "ok" ? "ok" : tone === "wn" ? "warn" : "alert";
  return (
    <div className={`msg ${tone}`} role={tone === "er" ? "alert" : "status"}>
      <Icon name={icon} /><div className="grow">{children}</div>{action}
    </div>
  );
}

/** Page-level warning banner (e.g. "3 remittances waiting"). */
/** `shortTitle` / `short`: the compact text phones show instead (Mobile.dc.html); wider screens show the full text. */
export function Banner({ title, children, action, icon = "warn", shortTitle, short }: {
  title: ReactNode; children?: ReactNode; action?: ReactNode; icon?: IconName; shortTitle?: ReactNode; short?: ReactNode;
}) {
  const both = (full: ReactNode, compact: ReactNode) => compact ? <><span className="b-full">{full}</span><span className="b-short">{compact}</span></> : full;
  return (
    <div className="alert" role="status">
      <Icon name={icon} />
      <div className="body"><b>{both(title, shortTitle)}</b>{children && <div>{both(children, short)}</div>}</div>
      {action}
    </div>
  );
}

/** Title block at the top of a page. */
/** On phones the Super Admin topbar already shows the section name, so the h1 hides there, unless `keepTitle`
 *  (a detail page whose title is the record's own name, e.g. one institution). */
export function PageHeader({ title, sub, actions, keepTitle }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; keepTitle?: boolean }) {
  return (
    <div className={`ph-hd ${keepTitle ? "keep" : ""}`}>
      <div><h1 className="h1">{title}</h1>{sub && <div className="sub">{sub}</div>}</div>
      {actions && <div className="acts">{actions}</div>}
    </div>
  );
}

const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("") || "?";

const AV_PX = { sm: 24, md: 30, lg: 40 } as const;
/**
 * Initials, or the picture when there is one (a short-lived signed URL from signMedia). Always next to the name, so
 * it is decorative (aria-hidden, empty alt). width/height are set (no layout shift); lazy, so off-screen rows in a
 * long list do not load their thumbnails until scrolled to.
 */
export function Avatar({ name, size, src, logo }: { name: string; size?: "sm" | "lg"; src?: string | null; /** a logo: shown whole (contain), not cropped */ logo?: boolean }) {
  const px = AV_PX[size ?? "md"];
  return (
    <span className={`av ${size ?? ""} ${src ? "pic" : ""} ${src && logo ? "logo" : ""}`} aria-hidden>
      {src ? <img src={src} alt="" width={px} height={px} loading="lazy" decoding="async" /> : initials(name)}
    </span>
  );
}
