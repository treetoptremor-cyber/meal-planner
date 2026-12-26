import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth/session";

// Next.js 16 calls middleware "proxy". It guards every page and API route except the ways of
// signing in, /save, which is only a shell that holds what the save button sent until the
// user is signed in, and shopping lists shared by link, whose link is their key.
const PUBLIC_PATHS = new Set([
  "/login",
  "/api/auth/google",
  "/api/auth/google/callback",
  "/api/auth/apple",
  "/api/auth/apple/callback",
  // Signing in as anyone, for local tests. The route answers 404 unless MOCK_EXTERNAL=1.
  "/api/auth/test",
  "/save",
  // Shown with no signal. The same page for everyone; the list on it is the phone's own copy.
  "/offline",
]);

// A shared list's page and its API. The route itself refuses a link that isn't shared.
const SHARED = /^\/(?:api\/)?list\/[A-Za-z0-9_-]{43}(?:\/items\/\d+)?$/;

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // The food log was called the diary. It is Notes now. Someone who isn't logged in still goes to login.
  if (pathname === "/diary" && verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value)) {
    const notes = request.nextUrl.clone();
    notes.pathname = "/notes";
    return NextResponse.redirect(notes, 308);
  }
  if (PUBLIC_PATHS.has(pathname) || SHARED.test(pathname) || verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value)) {
    return NextResponse.next();
  }
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const login = request.nextUrl.clone();
  login.pathname = "/login";
  login.search = "";
  return NextResponse.redirect(login);
}

export const config = {
  // Only the compiled CSS/JS, the icons and what makes the app installable are open.
  matcher: ["/((?!_next/static/|favicon\\.ico$|icons/[a-z0-9-]+\\.png$|manifest\\.webmanifest$|sw\\.js$).*)"],
};
