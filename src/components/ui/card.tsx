import type { HTMLAttributes, ReactNode } from "react";

export function Card({ pad, clip, className, ...rest }: { pad?: boolean; clip?: boolean } & HTMLAttributes<HTMLDivElement>) {
  return <div className={["cd", pad ? "pad" : "", clip ? "clip" : "", className ?? ""].filter(Boolean).join(" ")} {...rest} />;
}

/** Card title row: title + optional subtitle on the left, actions on the right. */
export function CardHeader({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="hd">
      <div><div className="ch1">{title}</div>{sub && <div className="sub">{sub}</div>}</div>
      {actions && <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>{actions}</div>}
    </div>
  );
}
