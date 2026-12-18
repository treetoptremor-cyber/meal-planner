import { mocksForced } from "@/lib/adapters/mode";
import { readEnv } from "@/lib/env";
import { authConfig } from "./session";

/** Signing in as any email, for local tests: only with MOCK_EXTERNAL=1, and never on Vercel. */
export const testSignInEnabled = () => mocksForced() && !readEnv("VERCEL") && authConfig() !== null;
