"use client";
import { ActionForm, Field } from "@/components/shared/action-form";
import { reviewRemittance } from "@/actions/finance";

export function ReviewActions({ id }: { id: string }) {
  return (
    <div className="mt-3 grid gap-4 sm:grid-cols-2">
      <ActionForm action={reviewRemittance} submitLabel="Approve">
        <input type="hidden" name="id" value={id} /><input type="hidden" name="approve" value="true" />
      </ActionForm>
      <details>
        <summary className="cursor-pointer text-sm text-rose-700">Reject</summary>
        <div className="mt-2">
          <ActionForm action={reviewRemittance} submitLabel="Reject নিশ্চিত করুন">
            <input type="hidden" name="id" value={id} /><input type="hidden" name="approve" value="false" />
            <Field label="কারণ (প্রতিষ্ঠান দেখতে পাবে)" name="note" />
          </ActionForm>
        </div>
      </details>
    </div>
  );
}
