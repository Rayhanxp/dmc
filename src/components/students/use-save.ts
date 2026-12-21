"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { StudentResult } from "@/actions/students";
import { useToast } from "@/components/ui/toast";
import type { StudentStatus } from "@/lib/validators/students";

// Shared by the student dialogs: the Dhaka months read on the server, who the dialog is about, and the save helper
// (runs one server action, shows its toast, refreshes the page).

export type Months = { this: string; next: string; today: string };
export type Who = { id: string; name: string; /** 8-digit student ID (035). */ studentNo: string; status: StudentStatus; classId: string | null; className: string | null;
  /** Admission date is in this month (022b): admission-only fees can be added by hand. */ admittedThisMonth?: boolean;
  admittedOn?: string; admissionMonth?: string };

export function useSave() {
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<StudentResult>({});
  const tc = useTranslations("common");
  const run = async (fn: () => Promise<StudentResult>): Promise<StudentResult | null> => {
    setBusy(true); setRes({});
    try {
      const r = await fn();
      if (r.error) { setRes(r); return null; }
      if (r.ok) toast.show({ tone: "ok", title: r.ok });
      if (r.warn) toast.show({ tone: "wn", title: r.warn });
      router.refresh();
      return r;
    } catch (e) {
      console.error(e);
      setRes({ error: tc("genericError") as StudentResult["error"] });
      return null;
    } finally { setBusy(false); }
  };
  return { busy, res, setRes, run };
}

