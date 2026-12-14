"use client";
import { ActionForm, Field } from "@/components/shared/action-form";
import { voidEntry } from "@/actions/finance";

export function VoidEntry({ kind, id }: { kind: "income" | "expense"; id: string }) {
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-rose-700">বাতিল</summary>
      <div className="mt-2 w-64">
        <ActionForm action={voidEntry} submitLabel="নিশ্চিত করুন">
          <input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} />
          <Field label="কারণ" name="reason" />
        </ActionForm>
      </div>
    </details>
  );
}
