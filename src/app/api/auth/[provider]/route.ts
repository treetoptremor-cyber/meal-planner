import { NextResponse, type NextRequest } from "next/server";
import { authorizeUrl, FLOW_COOKIE, FLOW_TTL_SECONDS, newFlow, provider, sealFlow } from "@/lib/auth/oauth";
import { loginProblem, redirectUriFor, secureCookies } from "@/lib/auth/redirects";
import { sessionUserId } from "@/lib/auth/server";
import { authConfig } from "@/lib/auth/session";

/** Sends the person to Google or Apple. `?link=1` connects that login to the account they're in. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const to = provider((await params).provider);
  const query = request.nextUrl.searchParams;
  if (!to || !authConfig()) {
    return new NextResponse(null, { status: 303, headers: { Location: loginProblem("provider", query.get("next")) } });
  }
  let link: number | null = null;
  if (query.get("link") === "1") {
    link = await sessionUserId();
    if (link === null) return new NextResponse(null, { status: 303, headers: { Location: "/login" } });
  }
  const flow = newFlow(to.id, link !== null ? "/profile" : query.get("next") === "/save" ? "/save" : "/", link);
  const response = new NextResponse(null, {
    status: 303,
    headers: { Location: authorizeUrl(to, flow, redirectUriFor(request, to.id)), "Cache-Control": "no-store" },
  });
  response.cookies.set(FLOW_COOKIE, sealFlow(flow), {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(request),
    path: "/api/auth",
    maxAge: FLOW_TTL_SECONDS,
  });
  return response;
}
