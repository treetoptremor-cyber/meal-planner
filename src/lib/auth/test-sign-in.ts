import { mocksForced } from "@/lib/adapters/mode";
import { readEnv } from "@/lib/env";
import { authConfig } from "./session";

/**
 * Signing in as any email, for local tests. Only with MOCK_EXTERNAL=1, never on Vercel, and never
 * with a DATABASE_URL: the live site always has one, so this can't open real data even if the
 * other two settings are wrong.
 */
export const testSignInEnabled = () =>
  mocksForced() && !readEnv("VERCEL") && !readEnv("DATABASE_URL") && authConfig() !== null;
