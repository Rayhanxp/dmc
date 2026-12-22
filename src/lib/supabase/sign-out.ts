import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Ends the session in THIS browser and answers with a redirect (a full page load, so the client router cache goes too).
 * signOut({ scope: "local" }) revokes this session's refresh token and clears its cookies through @supabase/ssr; then every
 * `sb-…` auth cookie still in the request is expired on the response as well, so the browser is logged out even if the
 * Auth server cannot be reached. Other devices stay signed in ("Sign out other devices" in Settings does that).
 */
export async function signOutResponse(req: NextRequest, to: URL): Promise<NextResponse> {
  const res = NextResponse.redirect(to, { status: 303 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url && key) {
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (list) => list.forEach(({ name, value, options }) => res.cookies.set(name, value, options)),
      },
    });
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) console.error("signOut failed; clearing the auth cookies anyway:", error.message);
  }
  for (const c of req.cookies.getAll()) {
    if (c.name.startsWith("sb-")) res.cookies.set(c.name, "", { path: "/", maxAge: 0, sameSite: "lax", httpOnly: false });
  }
  res.headers.set("Cache-Control", "no-store");
  return res;
}
