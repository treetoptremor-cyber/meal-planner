import { NextResponse, type NextRequest } from "next/server";
import { loginSucceeded, takeLoginAttempt } from "@/lib/auth/login-limit";
import { authConfig, checkPassword, createSessionToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/auth/session";
import { formFrom, readCapped } from "@/lib/body";
import { getDb } from "@/lib/db";

const MAX_FORM_BYTES = 8 * 1024;

const seeOther = (location: string) => new NextResponse(null, { status: 303, headers: { Location: location } });
/** Where logging in may lead: the home page, or a recipe waiting to be saved. Nowhere else. */
const nextOf = (value: FormDataEntryValue | null) => (value === "/save" ? "/save" : "/");
const badRequest = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(request: NextRequest) {
  if (!authConfig()) return seeOther("/login?error=config");
  // The one route open to anyone, so little is read.
  const body = await readCapped(request, MAX_FORM_BYTES);
  if (!body) return badRequest("That's too much to send", 413);
  let password: FormDataEntryValue | null;
  let next: string;
  try {
    const form = await formFrom(request, body);
    password = form.get("password");
    next = nextOf(form.get("next"));
  } catch {
    return badRequest("Expected a form submission", 400);
  }
  const back = (error: string) => seeOther(`/login?error=${error}${next === "/" ? "" : `&next=${encodeURIComponent(next)}`}`);

  // If attempts can't be counted, nobody gets in.
  try {
    const db = await getDb();
    if (!(await takeLoginAttempt(db, request.headers))) return back("wait");
    if (typeof password !== "string" || !checkPassword(password)) return back("password");
    await loginSucceeded(db, request.headers);
  } catch (error) {
    console.error("Login check failed:", error instanceof Error ? error.message : error);
    return back("unavailable");
  }

  const response = seeOther(next);
  response.cookies.set(SESSION_COOKIE, createSessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    // Always secure when deployed; plain http still works for local testing.
    secure: Boolean(process.env.VERCEL) || request.headers.get("x-forwarded-proto") === "https",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return response;
}
