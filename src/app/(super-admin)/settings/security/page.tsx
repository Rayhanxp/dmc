import { redirect } from "next/navigation";

// Security now lives on the Settings page (#security). Old links and bookmarks keep working.
export default function Page() {
  redirect("/settings#security");
}
