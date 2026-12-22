"use client";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

/** Copies a short value (e.g. one's own admin ID) and says so; if the clipboard is blocked, says to copy by hand. */
export function CopyButton({ value, label, ariaLabel }: { value: string; label: string; ariaLabel?: string }) {
  const t = useTranslations("common");
  const toast = useToast();
  return (
    <Button size="sm" variant="ghost" icon="copy" aria-label={ariaLabel} onClick={async () => {
      try { await navigator.clipboard.writeText(value); toast.show({ tone: "ok", title: t("copied") }); }
      catch { toast.show({ tone: "er", title: t("copyFailed") }); }
    }}>{label}</Button>
  );
}
