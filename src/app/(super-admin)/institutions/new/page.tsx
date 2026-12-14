import { ActionForm, Field } from "@/components/shared/action-form";
import { createInstitution } from "@/actions/institutions";

export default function NewInstitution() {
  return (
    <div className="max-w-lg">
      <h1 className="mb-6 text-2xl font-semibold text-slate-900">নতুন প্রতিষ্ঠান</h1>
      <ActionForm action={createInstitution} submitLabel="তৈরি করুন">
        <Field label="প্রতিষ্ঠানের নাম" name="name" />
        <Field label="কোড" name="code" placeholder="DMC-001" />
        <Field label="অবস্থান (ঐচ্ছিক)" name="location" />
      </ActionForm>
    </div>
  );
}
