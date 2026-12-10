import { exact, getCache, TTL, type Cache } from "@/lib/cache";
import { readEnv } from "@/lib/env";
import { callCounters } from "../counter";
import { adapterMode } from "../mode";
import { liveDataApiTransport, liveOEmbedTransport } from "./live";
import { mockDataApiTransport, mockOEmbedTransport } from "./mock";

export interface Video {
  id: string;
  title: string;
  channel: string;
  /** Only from the Data API: the description's ingredient-like lines, nothing else. */
  description: string | null;
  /** True when those lines may not be the whole ingredient list. */
  partial?: boolean;
}

/** One request; results in ID order, `null` if the video is unavailable. */
export type YouTubeTransport = (ids: string[]) => Promise<(Video | null)[]>;

export type YouTubeSource = "data-api" | "oembed";

export function getYouTube(deps: { cache?: Cache } = {}) {
  const mode = adapterMode("youtube");
  const apiKey = readEnv("YOUTUBE_API_KEY");
  const source: YouTubeSource = apiKey ? "data-api" : "oembed";
  const transport: YouTubeTransport =
    mode === "mock"
      ? source === "data-api"
        ? mockDataApiTransport
        : mockOEmbedTransport
      : source === "data-api"
        ? liveDataApiTransport(apiKey!)
        : liveOEmbedTransport;
  const cache = deps.cache ?? getCache();
  const calls = callCounters.youtube;

  return {
    mode,
    source,
    calls,
    /** The Data API takes 50 IDs per `videos.list` request; oEmbed takes one. */
    getVideos(ids: string[]): Promise<(Video | null)[]> {
      for (const id of ids) {
        if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return Promise.reject(new Error("Invalid YouTube video ID"));
      }
      return cache.fetchBatch<string, Video>({
        service: "youtube",
        purpose: "video",
        model: `${mode}:${source}`,
        items: ids,
        inputOf: (id) => exact(id), // video IDs are case-sensitive
        batchSize: source === "data-api" ? 50 : 1,
        ttlMs: TTL.youtube,
        loadBatch: (batch) => {
          calls.record(source === "data-api" ? "videos.list" : "oembed");
          return transport(batch);
        },
      });
    },
  };
}
