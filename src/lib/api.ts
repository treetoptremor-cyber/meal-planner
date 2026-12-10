import { z } from "zod";
import { AiError } from "@/lib/adapters/ai";
import { hasSession, unauthorized } from "@/lib/auth/server";
import { HouseholdError } from "@/lib/household/store";

const fail = (error: string, status: number) => Response.json({ error }, { status });

/** Wraps an API handler: checks the session, and turns errors into readable JSON. */
export function apiRoute<C>(handler: (request: Request, context: C) => Promise<unknown>) {
  return async (request: Request, context: C): Promise<Response> => {
    if (!(await hasSession())) return unauthorized();
    try {
      return Response.json(await handler(request, context));
    } catch (error) {
      if (error instanceof HouseholdError) return fail(error.message, error.status);
      if (error instanceof z.ZodError) return fail(error.issues[0]?.message ?? "That input isn't valid.", 400);
      if (error instanceof SyntaxError) return fail("Expected a JSON body.", 400);
      if (error instanceof AiError) return fail(error.message, 502);
      console.error("API error:", error);
      return fail("Something went wrong. Please try again.", 500);
    }
  };
}

export async function readBody<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  return schema.parse(await request.json());
}
