"use client";
import { useTranslations } from "next-intl";
import { createContext, forwardRef, useContext, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

type Ctx = { id: string; describedBy?: string; invalid: boolean; required?: boolean };
const FieldCtx = createContext<Ctx | null>(null);

/**
 * Label + control + hint/error. The control inside (Input, Select, Textarea, MoneyInput) gets the id,
 * aria-describedby and aria-invalid from here, so the label and messages are read out by screen readers.
 */
export function Field({ label, hint, error, optional, required, id: idProp, children, className }: {
  label: ReactNode; hint?: ReactNode; error?: ReactNode; optional?: boolean; required?: boolean; id?: string; children: ReactNode; className?: string;
}) {
  const tc = useTranslations("common");
  const auto = useId();
  const id = idProp ?? auto;
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  const describedBy = [errId, hintId].filter(Boolean).join(" ") || undefined;
  return (
    <FieldCtx.Provider value={{ id, describedBy, invalid: !!error, required }}>
      <div className={`fl ${className ?? ""}`}>
        <label htmlFor={id}>{label}{optional && <span className="opt"> {tc("optional")}</span>}{required && <span aria-hidden style={{ color: "var(--er)" }}> *</span>}</label>
        {children}
        {error ? <span id={errId} className="hint bad" role="alert">{error}</span> : null}
        {hint ? <span id={hintId} className="hint">{hint}</span> : null}
      </div>
    </FieldCtx.Provider>
  );
}

function useField(id?: string, className?: string) {
  const f = useContext(FieldCtx);
  return {
    id: id ?? f?.id,
    "aria-describedby": f?.describedBy,
    "aria-invalid": f?.invalid || undefined,
    required: f?.required,
    className: ["in", f?.invalid ? "bad" : "", className ?? ""].filter(Boolean).join(" "),
  };
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ id, className, ...rest }, ref) {
  return <input ref={ref} {...useField(id, className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ id, className, ...rest }, ref) {
  return <select ref={ref} {...useField(id, className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ id, className, ...rest }, ref) {
  return <textarea ref={ref} {...useField(id, className)} {...rest} />;
});

/** Amount input: ৳ prefix, right-aligned, decimal keypad on phones. The value stays a string (no float parsing here). */
export const MoneyInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type">>(function MoneyInput({ id, className, ...rest }, ref) {
  const p = useField(id, className);
  return (
    <div className="money">
      <span aria-hidden>৳</span>
      <input ref={ref} type="text" inputMode="decimal" autoComplete="off" pattern="[0-9]+(\.[0-9]{1,2})?" {...p} {...rest} />
    </div>
  );
});

/** On/off switch (role=switch). */
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="tg" disabled={disabled} onClick={() => onChange(!checked)} />;
}
