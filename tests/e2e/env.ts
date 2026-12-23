// Test-only values for the local e2e server. Not real credentials.
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
/** Opens the owner's account through the local test sign-in, which stands in for Google. */
export const E2E_OWNER = "e2e-owner@example.test";

// Empty strings override anything in .env.local, so e2e never uses real services.
export const E2E_ENV: Record<string, string> = {
  ADMIN_EMAIL: E2E_OWNER,
  SESSION_SECRET: "e2e-test-session-secret-not-for-production",
  MOCK_EXTERNAL: "1",
  // The whole suite runs in about a minute, far busier than a person.
  AI_LIMIT_PER_MINUTE: "100000",
  AI_LIMIT_PER_DAY: "1000000",
  DATABASE_URL: "",
  PGLITE_DIR: "memory://",
  STORAGE_DIR: ".data/e2e-blobs",
  AI_API_KEY: "",
  FDC_API_KEY: "",
  YOUTUBE_API_KEY: "",
  BLOB_READ_WRITE_TOKEN: "",
  BLOB_STORE_ID: "",
  APP_URL: "",
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  APPLE_CLIENT_ID: "",
  APPLE_TEAM_ID: "",
  APPLE_KEY_ID: "",
  APPLE_PRIVATE_KEY: "",
  SIGNUPS_OPEN: "",
};
