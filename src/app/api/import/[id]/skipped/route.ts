import { runAs } from "@/lib/auth/current-user";
import { sessionUserId, unauthorized } from "@/lib/auth/server";
import { UserError } from "@/lib/errors";
import { skippedReport } from "@/lib/library/import";
import { cardId } from "@/lib/library/validation";

type Context = { params: Promise<{ id: string }> };

/** The import's skipped lines, as a text file. */
export async function GET(_request: Request, { params }: Context): Promise<Response> {
  const user = await sessionUserId();
  if (user === null) return unauthorized();
  const id = cardId.safeParse((await params).id);
  if (!id.success) return Response.json({ error: "That import is no longer here." }, { status: 404 });
  try {
    const { fileName, text } = await runAs(user, () => skippedReport(id.data));
    return new Response(text, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof UserError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
