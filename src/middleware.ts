import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Reachable without a session. /set-password and /reset-password are NOT here: a verified link creates the session first.
const PUBLIC = ["/login", "/forgot-password", "/auth/confirm", "/auth/link-error"];
// The component gallery is a dev tool: reachable without login in development, 404 in production (see app/dev/layout.tsx).
const isDevTool = (path: string) => process.env.NODE_ENV !== "production" && (path === "/dev" || path.startsWith("/dev/"));

export async function middleware(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  if (isDevTool(req.nextUrl.pathname)) return res;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    // Not configured: only the login page (which explains this) is reachable.
    if (req.nextUrl.pathname !== "/login") return NextResponse.redirect(new URL("/login?error=not_configured", req.url));
    return res;
  }
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user && !PUBLIC.includes(req.nextUrl.pathname)) {
    return NextResponse.redirect(new URL("/login", req.url));
  }
  return res;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
