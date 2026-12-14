import { ActionForm, Field } from "@/components/shared/action-form";
import { createInstitution } from "@/actions/institutions";

export default function NewInstitution() {
  return (
    <div className="max-w-lg">
      <h1 className="mb-6 text-2xl font-semibold text-slate-900">নতুন প্রতিষ্ঠান</h1>
      <ActionForm action={createInstitution} submitLabel="তৈরি করুন">
        <Field label="প্রতিষ্ঠানের নাম" name="name" />
        <Field label="নাম (বাংলায়, ঐচ্ছিক)" name="nameBn" />
        <Field label="কোড (পরে বদলানো যাবে না)" name="code" placeholder="DMC-001" />
        <Field label="ঠিকানা" name="address" />
        <Field label="ফোন (ঐচ্ছিক)" name="phone" />
        <Field label="EIIN (ঐচ্ছিক)" name="eiin" />
        <Field label="বোর্ড কলেজ কোড (ঐচ্ছিক)" name="boardCollegeCode" />
        <Field label="প্রতিষ্ঠার সাল (ঐচ্ছিক)" name="establishedYear" type="number" />
      </ActionForm>
    </div>
  );
}
