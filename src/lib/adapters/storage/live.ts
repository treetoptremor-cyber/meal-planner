import { del, get, put } from "@vercel/blob";
import type { StorageTransport } from "./index";

// Vercel Blob reads its own credentials from the environment.
export const liveStorageTransport: StorageTransport = {
  async put(key, { bytes, contentType }) {
    await put(key, Buffer.from(bytes), {
      access: "private",
      contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
    });
  },
  async get(key) {
    const result = await get(key, { access: "private" });
    if (!result || !result.stream) return null;
    return new Uint8Array(await new Response(result.stream).arrayBuffer());
  },
  async delete(key) {
    await del(key);
  },
};
