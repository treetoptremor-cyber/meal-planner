import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { readEnv } from "@/lib/env";
import type { StorageTransport } from "./index";

// Local disk. The turbopackIgnore comments stop the build from tracing the whole project.
const fileFor = (key: string) =>
  path.resolve(/* turbopackIgnore: true */ readEnv("STORAGE_DIR") ?? ".data/blobs", key);

export const mockStorageTransport: StorageTransport = {
  async put(key, { bytes }) {
    const file = fileFor(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
  },
  async get(key) {
    try {
      return new Uint8Array(await readFile(fileFor(key)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  },
  async delete(key) {
    await rm(fileFor(key), { force: true });
  },
};
