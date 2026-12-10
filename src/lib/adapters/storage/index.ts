import { sha256 } from "@/lib/cache/normalize";
import { callCounters } from "../counter";
import { adapterMode } from "../mode";
import { liveStorageTransport } from "./live";
import { mockStorageTransport } from "./mock";

const EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
} as const;

export type PhotoType = keyof typeof EXTENSIONS;

export interface StoredPhoto {
  bytes: Uint8Array;
  contentType: PhotoType;
}

export interface StorageTransport {
  put(key: string, photo: StoredPhoto): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
}

function typeOfKey(key: string): PhotoType {
  const match = /^photos\/[0-9a-f]{64}\.(jpg|png|webp|gif)$/.exec(key);
  if (!match) throw new Error("Invalid storage key");
  return (Object.keys(EXTENSIONS) as PhotoType[]).find((type) => EXTENSIONS[type] === match[1])!;
}

/** Private photo storage. Keys are content hashes, so re-uploads overwrite themselves. */
export function getStorage() {
  const mode = adapterMode("storage");
  const transport = mode === "live" ? liveStorageTransport : mockStorageTransport;
  const calls = callCounters.storage;

  return {
    mode,
    calls,
    async put(bytes: Uint8Array, contentType: PhotoType): Promise<{ key: string }> {
      if (!Object.hasOwn(EXTENSIONS, contentType)) throw new Error("Unsupported photo type");
      const key = `photos/${sha256(bytes)}.${EXTENSIONS[contentType]}`;
      calls.record("put");
      await transport.put(key, { bytes, contentType });
      return { key };
    },
    async get(key: string): Promise<StoredPhoto | null> {
      const contentType = typeOfKey(key);
      calls.record("get");
      const bytes = await transport.get(key);
      return bytes ? { bytes, contentType } : null;
    },
    async delete(key: string): Promise<void> {
      typeOfKey(key);
      calls.record("delete");
      await transport.delete(key);
    },
  };
}
