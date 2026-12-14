import { redirect } from "next/navigation";
import { getSessionProfile, homeFor } from "@/lib/auth";

export default async function Home() {
  const p = await getSessionProfile();
  redirect(p ? homeFor(p.role) : "/login");
}
