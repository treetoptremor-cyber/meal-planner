import { NextResponse, type NextRequest } from "next/server";
import { authConfig, checkPassword, createSessionToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/auth/session";

const seeOther = (location: string) => new NextResponse(null, { status: 303, headers: { Location: location } });

export async function POST(request: NextRequest) {
  if (!authConfig()) return seeOther("/login?error=config");
  let password: FormDataEntryValue | null;
  try {
    password = (await request.formData()).get("password");
  } catch {
    return NextResponse.json({ error: "Expected a form submission" }, { status: 400 });
  }
  if (typeof password !== "string" || !checkPassword(password)) return seeOther("/login?error=password");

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
