"use client";
import { useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { IconButton } from "./button";
import { Icon } from "./icons";

type Tone = "ok" | "wn" | "er";
type T = { id: number; tone: Tone; title: string; body?: string };
type Api = { show: (t: Omit<T, "id">) => void };

const Ctx = createContext<Api | null>(null);

/** Wrap the app once. Toasts are announced politely (errors assertively) and dismiss after 5s (errors stay). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<T[]>([]);
  const seq = useRef(0);
  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const show = useCallback((t: Omit<T, "id">) => setItems((xs) => [...xs.slice(-3), { ...t, id: ++seq.current }]), []);
  const api = useMemo(() => ({ show }), [show]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="toasts" aria-live="polite" aria-relevant="additions">
        {items.map((t) => <ToastItem key={t.id} t={t} onClose={() => dismiss(t.id)} />)}
      </div>
    </Ctx.Provider>
  );
}

function ToastItem({ t, onClose }: { t: T; onClose: () => void }) {
  const tc = useTranslations("common");
  useEffect(() => {
    if (t.tone === "er") return;
    const h = setTimeout(onClose, 5000);
    return () => clearTimeout(h);
  }, [t.tone, onClose]);
  return (
    <div className={`toast ${t.tone}`} role={t.tone === "er" ? "alert" : "status"}>
      <Icon name={t.tone === "ok" ? "ok" : t.tone === "wn" ? "warn" : "alert"} />
      <div className="body"><b>{t.title}</b>{t.body && <div className="hint">{t.body}</div>}</div>
      <IconButton icon="x" label={tc("close")} small onClick={onClose} />
    </div>
  );
}

/** Like useToast, but returns null outside a ToastProvider (e.g. the login page). */
export function useOptionalToast(): Api | null {
  return useContext(Ctx);
}

export function useToast(): Api {
  const c = useContext(Ctx);
  if (!c) throw new Error("useToast must be used inside <ToastProvider>");
  return c;
}
