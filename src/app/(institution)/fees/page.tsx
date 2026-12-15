import { redirect } from "next/navigation";

// Fee categories and classes moved to Settings (PR 5.1); the fees/obligations overview comes in a later Phase 5 step.
export default function Fees() {
  redirect("/account/settings#fees");
}
