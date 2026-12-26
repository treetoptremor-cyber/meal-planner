import { z } from "zod";
import { AiError, AiRateLimitError } from "@/lib/adapters/ai";
import { requireOwner, runAs } from "@/lib/auth/current-user";
import { sessionUserId, unauthorized } from "@/lib/auth/server";
import { readCapped } from "@/lib/body";
import { shareOwner } from "@/lib/plan/share";
import { UserError } from "@/lib/errors";
import { PROGRESS_TYPE, type ProgressLine, type Report } from "@/lib/progress";

/** Far more than any screen sends. Photos have their own limit (`lib/pantry/upload`). */
export const MAX_JSON_BYTES = 256 * 1024;

interface Failure {
  error: string;
  status: number;
  headers?: Record<string, string>;
}

/** What to tell the person about an error. Details of unexpected ones stay in the log. */
function failureOf(error: unknown): Failure {
  if (error instanceof UserError) return { error: error.message, status: error.status };
  if (error instanceof z.ZodError) return { error: error.issues[0]?.message ?? "That input isn't valid.", status: 400 };
  if (error instanceof SyntaxError) return { error: "Expected a JSON body.", status: 400 };
  if (error instanceof AiRateLimitError) {
    return { error: error.message, status: 429, headers: { "Retry-After": String(error.retryAfterSeconds) } };
  }
  if (error instanceof AiError) return { error: error.message, status: 502 };
  console.error("API error:", error);
  return { error: "Something went wrong. Please try again.", status: 500 };
}

// Household data is never to be kept by a browser or a shared cache. The one exception is the
// shopping list, which `lib/offline-list` keeps on purpose.
const NO_STORE = { "Cache-Control": "no-store" };

// The host refuses an answer over 4.5 MB unless it is streamed, and a library of thousands of
// recipes is bigger than that. Answers past this many characters go out as a stream.
const STREAM_OVER = 1024 * 1024;
const STREAM_CHUNK = 256 * 1024;

function jsonResponse(value: unknown): Response {
  const body = JSON.stringify(value);
  if (body === undefined || body.length <= STREAM_OVER) return Response.json(value, { headers: NO_STORE });
  const bytes = new TextEncoder().encode(body);
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(bytes.subarray(sent, sent + STREAM_CHUNK));
      sent += STREAM_CHUNK;
      if (sent >= bytes.length) controller.close();
    },
  });
  return new Response(stream, { headers: { ...NO_STORE, "Content-Type": "application/json" } });
}

async function answer(work: () => Promise<unknown>): Promise<Response> {
  try {
    return jsonResponse(await work());
  } catch (error) {
    const { error: message, status, headers } = failureOf(error);
    return Response.json({ error: message }, { status, headers: { ...NO_STORE, ...headers } });
  }
}

/** Wraps an API handler: checks the session, and turns errors into readable JSON. */
export function apiRoute<C>(handler: (request: Request, context: C) => Promise<unknown>) {
  return async (request: Request, context: C): Promise<Response> => {
    const user = await sessionUserId();
    if (user === null) return unauthorized();
    return runAs(user, () => answer(() => handler(request, context)));
  };
}

/** One JSON object per line: each step as it starts, then the result or the error. */
function streamed(work: (report: Report) => Promise<unknown>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (line: ProgressLine) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
        } catch {
          // The phone went away. The work still finishes and is saved.
        }
      };
      try {
        send({ type: "done", data: await work((progress) => send({ type: "step", progress })) });
      } catch (error) {
        const { error: message, status } = failureOf(error);
        send({ type: "error", error: message, status });
      }
      try {
        controller.close();
      } catch {
        // Already cancelled.
      }
    },
  });
  // "no-transform" stops compression from holding lines back.
  return new Response(stream, { headers: { "Content-Type": PROGRESS_TYPE, "Cache-Control": "no-store, no-transform" } });
}

/** Like `apiRoute`, for changing what everyone shares, such as the library: the owner only. */
export function ownerRoute<C>(handler: (request: Request, context: C) => Promise<unknown>) {
  return apiRoute<C>(async (request, context) => {
    requireOwner();
    return handler(request, context);
  });
}

/**
 * Like `apiRoute`, for a shopping list shared by link: no sign-in, and the work runs as the
 * account whose list the link opens. A link that has been stopped opens nothing.
 */
export function sharedRoute<C extends { params: Promise<{ token: string }> }>(handler: (request: Request, context: C) => Promise<unknown>) {
  return async (request: Request, context: C): Promise<Response> => {
    const user = await shareOwner((await context.params).token);
    if (user === null) {
      return Response.json({ error: "This shopping list isn't shared any more. Ask for a new link." }, { status: 404, headers: NO_STORE });
    }
    return runAs(user, () => answer(() => handler(request, context)));
  };
}

/**
 * Like `apiRoute`, for long work. A caller that asks for progress gets it line by line;
 * anyone else gets the same answers as from `apiRoute`.
 */
export function progressRoute<C>(handler: (request: Request, report: Report, context: C) => Promise<unknown>) {
  return async (request: Request, context: C): Promise<Response> => {
    const user = await sessionUserId();
    if (user === null) return unauthorized();
    return runAs(user, async () => {
      if (!request.headers.get("accept")?.includes(PROGRESS_TYPE)) {
        return answer(() => handler(request, () => {}, context));
      }
      return streamed((report) => handler(request, report, context));
    });
  };
}

async function bodyText(request: Request, maxBytes: number): Promise<string> {
  const body = await readCapped(request, maxBytes);
  if (!body) throw new UserError("That's too much to send at once.", 413);
  return new TextDecoder().decode(body);
}

export async function readBody<S extends z.ZodType>(request: Request, schema: S, maxBytes = MAX_JSON_BYTES): Promise<z.infer<S>> {
  return schema.parse(JSON.parse(await bodyText(request, maxBytes)));
}

/** As `readBody`, but `null` when nothing was sent: a bodyless POST still arrives with an empty stream. */
export async function readOptionalBody<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S> | null> {
  const text = await bodyText(request, MAX_JSON_BYTES);
  return text ? schema.parse(JSON.parse(text)) : null;
}
