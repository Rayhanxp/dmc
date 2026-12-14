"use client";
import { useTranslations } from "next-intl";
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import type { FormState } from "@/actions/institutions";

export function ActionForm<S extends FormState>({ action, submitLabel, children }: {
  action: (s: S, fd: FormData) => Promise<S>; submitLabel: string; children: ReactNode;
}) {
  const tc = useTranslations("common");
  const [state, run, pending] = useActionState<S, FormData>(action, {} as Awaited<S>);
  const ref = useRef<HTMLFormElement>(null);
  // clear fields after a successful save so the same values are not submitted twice by accident
  useEffect(() => { if (state.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={run} className="space-y-4">
      {children}
      {state.error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{state.error}</p>}
      {state.ok && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{state.ok}</p>}
      <button disabled={pending} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60">
        {pending ? tc("pleaseWait") : submitLabel}
      </button>
    </form>
  );
}

export function Field({ label, name, type = "text", placeholder }: { label: string; name: string; type?: string; placeholder?: string }) {
  return (
    <label className="block text-sm font-medium text-slate-700">{label}
      <input name={name} type={type} placeholder={placeholder}
        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200" />
    </label>
  );
}

export function Select({ label, name, options }: { label: string; name: string; options: { value: string; label: string }[] }) {
  return (
    <label className="block text-sm font-medium text-slate-700">{label}
      <select name={name} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200">
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}
