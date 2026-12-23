import { NextResponse, type NextRequest } from "next/server";
import { accountFor } from "@/lib/auth/accounts";
import { loginProblem, secureCookies } from "@/lib/auth/redirects";
import { createSessionToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/auth/session";
import { testSignInEnabled } from "@/lib/auth/test-sign-in";
import { formFrom, readCapped } from "@/lib/body";

const MAX_FORM_BYTES = 4 * 1024;

const seeOther = (location: string) => new NextResponse(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });

/**
 * Signs in as any email, for local testing with MOCK_EXTERNAL=1 only. It stands in for Google,
 * so ADMIN_EMAIL opens the owner's account here too, and other emails make accounts only while
 * SIGNUPS_OPEN is 1. Never available on Vercel, or with a real database.
 */
export async function POST(request: NextRequest) {
  if (!testSignInEnabled()) return new Response("Not found", { status: 404 });
  const body = await readCapped(request, MAX_FORM_BYTES);
  if (!body) return seeOther("/login?error=oauth");
  let email: string;
  let next: string | null = null;
  try {
    const form = await formFrom(request, body);
    email = String(form.get("email") ?? "").trim().toLowerCase();
    // A recipe waiting to be saved, as with Google and Apple. Nowhere else.
    if (form.get("next") === "/save") next = "/save";
  } catch {
    return seeOther("/login?error=oauth");
  }
  if (!/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 200) return seeOther(loginProblem("oauth", next));
  const result = await accountFor({ provider: "google", subject: `test:${email}`, email }, null);
  if (!result.ok) return seeOther(loginProblem(result.reason, next));
  const response = seeOther(next ?? "/");
  response.cookies.set(SESSION_COOKIE, createSessionToken(result.userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(request),
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return response;
}
