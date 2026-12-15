import { redirect } from "next/navigation";

// Settings → Security now lives on the Settings page (Phase 4b). Old links keep working.
export default function Page() {
  redirect("/settings#security");
}
