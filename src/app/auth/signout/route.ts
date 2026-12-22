import type { NextRequest } from "next/server";
import { signOutResponse } from "@/lib/supabase/sign-out";

// Server components cannot clear auth cookies, so guards (deactivated admin, no institution) redirect here to end the
// session, then on to the login page with a known reason. Only listed reasons are passed through.
const REASONS = new Set(["no_institution", "inactive"]);

export async function GET(req: NextRequest) {
  const reason = req.nextUrl.searchParams.get("reason");
  const to = new URL("/login", req.url);
  if (reason && REASONS.has(reason)) to.searchParams.set("error", reason);
  return signOutResponse(req, to);
}
