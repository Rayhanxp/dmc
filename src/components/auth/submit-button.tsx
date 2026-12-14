"use client";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

/** Primary full-width submit for server-action forms; shows the pending label while the action runs. */
export function SubmitButton({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" variant="primary" block loading={pending}>{pending ? pendingLabel : label}</Button>;
}
