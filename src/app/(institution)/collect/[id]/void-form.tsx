"use client";
import { ActionForm, Field } from "@/components/shared/action-form";
import { voidPayment } from "@/actions/payments";

export function VoidForm({ paymentId }: { paymentId: string }) {
  return (
    <ActionForm action={voidPayment} submitLabel="পেমেন্ট বাতিল করুন">
      <input type="hidden" name="paymentId" value={paymentId} />
      <Field label="বাতিলের কারণ" name="reason" />
    </ActionForm>
  );
}
