import { NextResponse, type NextRequest } from "next/server";
import { loginSucceeded, takeLoginAttempt } from "@/lib/auth/login-limit";
import { authConfig, checkPassword, createSessionToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/auth/session";
import { formFrom, readCapped } from "@/lib/body";
import { getDb } from "@/lib/db";

const MAX_FORM_BYTES = 8 * 1024;

const seeOther = (location: string) => new NextResponse(null, { status: 303, headers: { Location: location } });
const badRequest = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(request: NextRequest) {
  if (!authConfig()) return seeOther("/login?error=config");
  // The one route open to anyone, so little is read.
  const body = await readCapped(request, MAX_FORM_BYTES);
  if (!body) return badRequest("That's too much to send", 413);
  let password: FormDataEntryValue | null;
  try {
    password = (await formFrom(request, body)).get("password");
  } catch {
    return badRequest("Expected a form submission", 400);
  }

  // If attempts can't be counted, nobody gets in.
  try {
    const db = await getDb();
    if (!(await takeLoginAttempt(db, request.headers))) return seeOther("/login?error=wait");
    if (typeof password !== "string" || !checkPassword(password)) return seeOther("/login?error=password");
    await loginSucceeded(db, request.headers);
  } catch (error) {
    console.error("Login check failed:", error instanceof Error ? error.message : error);
    return seeOther("/login?error=unavailable");
  }

  const response = seeOther("/");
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
