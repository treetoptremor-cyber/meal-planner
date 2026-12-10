// How far a long request has got. Shared by the server and the screen.

export const PROGRESS_TYPE = "application/x-ndjson";

export interface Progress {
  /** 1-based, out of `steps`. Steps that aren't needed are passed over. */
  step: number;
  steps: number;
  label: string;
}

export type Report = (progress: Progress) => void;

export type ProgressLine =
  | { type: "step"; progress: Progress }
  | { type: "done"; data: unknown }
  | { type: "error"; error: string; status: number };
