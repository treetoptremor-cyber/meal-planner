import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { hasSession, unauthorized } from "@/lib/auth/server";

export async function POST() {
  if (!(await hasSession())) return unauthorized();
  const response = new NextResponse(null, { status: 303, headers: { Location: "/login" } });
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
