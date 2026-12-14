import Link from "next/link";
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "danger-solid" | "success";
export type ButtonSize = "sm" | "md" | "lg";

const V: Record<ButtonVariant, string> = { primary: "p", secondary: "", ghost: "g", danger: "d", "danger-solid": "dp", success: "okp" };
const S: Record<ButtonSize, string> = { sm: "sm", md: "", lg: "l" };

export function btnClass({ variant = "secondary", size = "md", block, className }: { variant?: ButtonVariant; size?: ButtonSize; block?: boolean; className?: string }) {
  return ["bt", V[variant], S[size], block ? "blk" : "", className ?? ""].filter(Boolean).join(" ");
}

type Common = { variant?: ButtonVariant; size?: ButtonSize; block?: boolean; icon?: IconName; children?: ReactNode };

/** Button. `loading` disables it, shows a spinner and keeps the label (no layout jump). */
export function Button({ variant, size, block, icon, loading, children, className, disabled, type = "button", ...rest }:
  Common & { loading?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={btnClass({ variant, size, block, className })} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <span className="spin" aria-hidden /> : icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}

/** A link styled as a button (navigation, not an action). */
export function ButtonLink({ variant, size, block, icon, children, className, ...rest }: Common & ComponentProps<typeof Link>) {
  return <Link className={btnClass({ variant, size, block, className })} {...rest}>{icon && <Icon name={icon} />}{children}</Link>;
}

/** Square icon-only button. A label is required for screen readers. */
export function IconButton({ icon, label, small, className, type = "button", ...rest }:
  { icon: IconName; label: string; small?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={`ib ${small ? "s" : ""} ${className ?? ""}`} aria-label={label} title={label} {...rest}>
      <Icon name={icon} />
    </button>
  );
}
