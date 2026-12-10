import { ingredientText } from "../fetcher/ingredient-text";
import type { Video, YouTubeTransport } from "./index";

interface VideosListResponse {
  items?: { id: string; snippet: { title: string; channelTitle: string; description?: string } }[];
}

export function liveDataApiTransport(apiKey: string): YouTubeTransport {
  return async (ids) => {
    const url = new URL("https://www.googleapis.com/youtube/v3/videos");
    url.searchParams.set("part", "snippet");
    url.searchParams.set("id", ids.join(","));
    const response = await fetch(url, {
      headers: { "X-Goog-Api-Key": apiKey },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`YouTube request failed with status ${response.status}`);
    const data = (await response.json()) as VideosListResponse;
    const byId = new Map(
      (data.items ?? []).map(({ id, snippet }): [string, Video] => {
        const { text, partial } = ingredientText(snippet.description ?? "");
        return [
          id,
          {
            id,
            title: snippet.title,
            channel: snippet.channelTitle,
            description: text,
            ...(text && partial ? { partial } : {}),
          },
        ];
      }),
    );
    return ids.map((id) => byId.get(id) ?? null);
  };
}

export const liveOEmbedTransport: YouTubeTransport = (ids) =>
  Promise.all(
    ids.map(async (id) => {
      const url = new URL("https://www.youtube.com/oembed");
      url.searchParams.set("url", `https://www.youtube.com/watch?v=${id}`);
      url.searchParams.set("format", "json");
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      // Private, removed or unknown videos.
      if ([400, 401, 403, 404].includes(response.status)) return null;
      if (!response.ok) throw new Error(`YouTube request failed with status ${response.status}`);
      const data = (await response.json()) as { title: string; author_name: string };
      return { id, title: data.title, channel: data.author_name, description: null };
    }),
  );
