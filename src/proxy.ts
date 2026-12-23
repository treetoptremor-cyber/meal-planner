import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth/session";

// Next.js 16 calls middleware "proxy". It guards every page and API route except the ways of
// logging in, and /save, which is only a shell that holds what the save button sent until the
// user is logged in.
const PUBLIC_PATHS = new Set([
  "/login",
  "/api/auth/login",
  "/api/auth/google",
  "/api/auth/google/callback",
  "/api/auth/apple",
  "/api/auth/apple/callback",
  // Signing in as anyone, for local tests. The route answers 404 unless MOCK_EXTERNAL=1.
  "/api/auth/test",
  "/save",
]);

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // The food log was called the diary. It is Notes now. Someone who isn't logged in still goes to login.
  if (pathname === "/diary" && verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value)) {
    const notes = request.nextUrl.clone();
    notes.pathname = "/notes";
    return NextResponse.redirect(notes, 308);
  }
  if (PUBLIC_PATHS.has(pathname) || verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value)) {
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
  // Only the compiled CSS/JS and the favicon are open.
  matcher: ["/((?!_next/static/|favicon\\.ico$).*)"],
};
