/** A link the app refuses or fails to fetch. The message is safe to show the user. */
export class FetchError extends Error {
  constructor(
    message: string,
    readonly reason: "blocked" | "too_large" | "timeout" | "status" | "content_type" | "network",
    options?: ErrorOptions,
    /** The site's answer, for a "status" error. */
    readonly status?: number,
  ) {
    super(message, options);
    this.name = "FetchError";
  }
}
