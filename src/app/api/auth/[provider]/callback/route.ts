import { NextResponse, type NextRequest } from "next/server";
import { accountFor } from "@/lib/auth/accounts";
import { finishFlow, FLOW_COOKIE, openFlow, provider } from "@/lib/auth/oauth";
import { loginProblem, redirectUriFor, secureCookies } from "@/lib/auth/redirects";
import { sessionUserId } from "@/lib/auth/server";
import { createSessionToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/auth/session";

/** Where Google and Apple send the person back to. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const go = (location: string) => {
    const response = new NextResponse(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
    response.cookies.set(FLOW_COOKIE, "", { path: "/api/auth", maxAge: 0 });
    return response;
  };
  const from = provider((await params).provider);
  const flow = openFlow(request.cookies.get(FLOW_COOKIE)?.value);
  const query = request.nextUrl.searchParams;
  const code = query.get("code");
  if (!from || !flow || flow.provider !== from.id || query.get("state") !== flow.state || !code) return go(loginProblem("oauth", flow?.next));
  // Connecting a login to an account needs that account to still be the one signed in.
  if (flow.link !== null && (await sessionUserId()) !== flow.link) return go("/login?error=oauth");

  let result;
  try {
    const who = await finishFlow(from, flow, code, redirectUriFor(request, from.id));
    result = await accountFor({ provider: from.id, ...who }, flow.link);
  } catch (error) {
    console.error("Sign-in failed:", error instanceof Error ? error.message : error);
    return go(loginProblem("oauth", flow.next));
  }
  if (!result.ok) return go(flow.link !== null ? `/profile?taken=${from.id}` : loginProblem(result.reason, flow.next));

  const response = go(flow.next);
  response.cookies.set(SESSION_COOKIE, createSessionToken(Date.now(), result.userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(request),
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return response;
}
