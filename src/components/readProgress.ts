// Reads the line-by-line answer of a long request (see `progressRoute` in lib/api).
import type { ProgressLine, Report } from "@/lib/progress";

const dropped = () => new Error("The connection dropped before it finished. Try again.");

export async function readProgress<R>(response: Response, report: Report): Promise<R> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw dropped();
    });
    rest += decoder.decode(value, { stream: !done });
    const lines = rest.split("\n");
    rest = lines.pop()!;
    for (const line of lines) {
      const message = JSON.parse(line) as ProgressLine;
      if (message.type === "done") return message.data as R;
      if (message.type === "error") throw new Error(message.error);
      report(message.progress);
    }
    // Ended with neither a result nor an error: it was cut off.
    if (done) throw dropped();
  }
}
