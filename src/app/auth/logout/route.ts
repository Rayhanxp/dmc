import { NextResponse, type NextRequest } from "next/server";
import { signOutResponse } from "@/lib/supabase/sign-out";

// The Logout button (user menu, mobile sheet, "not you?" on set-password) is a plain <form method="post"> to here:
// no JS needed, and the redirect is a full page load, so no protected page stays in the client router cache.
// POST only and same origin only: a link or another site cannot sign anyone out.
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return new NextResponse(null, { status: 403 });
  return signOutResponse(req, new URL("/login", req.url));
}
