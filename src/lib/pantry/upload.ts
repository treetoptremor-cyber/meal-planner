import type { AiImage } from "@/lib/adapters/ai";
import { formFrom, readCapped } from "@/lib/body";
import { UserError } from "@/lib/errors";
import { localToday } from "./amounts";
import type { PantryInput } from "./parse";
import { PANTRY_LIMITS } from "./types";
import { today as todaySchema } from "./validation";

const startsWith = (bytes: Uint8Array, signature: string, at = 0) =>
  [...signature].every((char, index) => bytes[at + index] === char.charCodeAt(0));

/** Decided by the file's own first bytes, never by the name or type the browser claims. */
export function imageType(bytes: Uint8Array): AiImage["mimeType"] | null {
  if (startsWith(bytes, "\xff\xd8\xff")) return "image/jpeg";
  if (startsWith(bytes, "\x89PNG\r\n\x1a\n")) return "image/png";
  if (startsWith(bytes, "GIF87a") || startsWith(bytes, "GIF89a")) return "image/gif";
  if (startsWith(bytes, "RIFF") && startsWith(bytes, "WEBP", 8)) return "image/webp";
  return null;
}

const tooLarge = () => new UserError("Those photos are too large. Try fewer at a time.", 413);

/** Reads and checks the upload form: typed `text`, or up to 5 `photos`. */
export async function readPantryUpload(request: Request): Promise<{ input: PantryInput; today: string }> {
  // Never more than this is read, whatever the sender says. Allows for the form's own overhead.
  const body = await readCapped(request, PANTRY_LIMITS.uploadBytes + 100_000);
  if (!body) throw tooLarge();
  let form: FormData;
  try {
    form = await formFrom(request, body);
  } catch {
    throw new UserError("Type some items or choose a photo.");
  }

  const date = todaySchema.safeParse(form.get("today"));
  const today = date.success ? date.data : localToday();
  const typed = form.get("text");
  const text = typeof typed === "string" ? typed.trim() : "";
  const files = form.getAll("photos").filter((value): value is File => typeof value !== "string");

  if (text && files.length) throw new UserError("Send typed items or photos, not both at once.");
  if (!text && !files.length) throw new UserError("Type some items or choose a photo.");
  if (text) {
    if (text.length > PANTRY_LIMITS.textLength) {
      throw new UserError(`That list is too long. Keep it under ${PANTRY_LIMITS.textLength} characters.`, 413);
    }
    return { input: { text }, today };
  }

  if (files.length > PANTRY_LIMITS.photos) throw new UserError(`Choose up to ${PANTRY_LIMITS.photos} photos at a time.`);
  if (files.reduce((total, file) => total + file.size, 0) > PANTRY_LIMITS.uploadBytes) throw tooLarge();
  const images: AiImage[] = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mimeType = imageType(bytes);
    if (!mimeType) throw new UserError("Photos must be JPEG, PNG, WebP or GIF images.");
    images.push({ bytes, mimeType });
  }
  return { input: { images }, today };
}
