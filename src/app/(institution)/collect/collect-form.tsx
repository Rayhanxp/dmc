"use client";
import { useState, useMemo } from "react";
import { ActionForm, Field, Select } from "@/components/shared/action-form";
import { recordPayment } from "@/actions/payments";
import { formatBDT } from "@/lib/money";

type Student = { id: string; label: string; due: string };

export function CollectForm({ students, initialId, requestId }: { students: Student[]; initialId?: string; requestId: string }) {
  // Only accept an initial id that is actually in the list, so the shown option, the shown due and the submitted value agree.
  const [id, setId] = useState(() => (initialId && students.some((s) => s.id === initialId) ? initialId : students[0]?.id ?? ""));
  const due = useMemo(() => students.find((s) => s.id === id)?.due ?? "0", [id, students]);
  return (
    <ActionForm action={recordPayment} submitLabel="আদায় নিশ্চিত করুন">
      <input type="hidden" name="requestId" value={requestId} />
      <label className="block text-sm font-medium text-slate-700">শিক্ষার্থী
        <select name="studentId" value={id} onChange={(e) => setId(e.target.value)}
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
          {!students.some((s) => s.id === id) && <option value="" disabled>শিক্ষার্থী বেছে নিন</option>}
          {students.map((s) => <option key={s.id} value={s.id}>{s.label} — বকেয়া {formatBDT(s.due)}</option>)}
        </select>
      </label>
      <p className="text-sm text-slate-600">মোট বকেয়া: <strong>{formatBDT(due)}</strong>. আংশিক পরিশোধ করা যাবে, বেশি নয়। পুরনো মাসের বকেয়া আগে কাটবে।</p>
      <Field label="পরিমাণ (৳)" name="amount" type="number" />
      <Select label="মাধ্যম" name="method" options={[
        { value: "cash", label: "নগদ (Cash)" }, { value: "bkash", label: "bKash" }, { value: "nagad", label: "Nagad" },
        { value: "bank", label: "ব্যাংক" }, { value: "other", label: "অন্যান্য" },
      ]} />
      <Field label="নোট (ঐচ্ছিক)" name="note" />
    </ActionForm>
  );
}
