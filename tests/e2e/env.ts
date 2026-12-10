// Test-only values for the local e2e server. Not real credentials.
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
export const E2E_PASSWORD = "e2e-test-password";

// Empty strings override anything in .env.local, so e2e never uses real services.
export const E2E_ENV: Record<string, string> = {
  APP_PASSWORD: E2E_PASSWORD,
  SESSION_SECRET: "e2e-test-session-secret-not-for-production",
  MOCK_EXTERNAL: "1",
  DATABASE_URL: "",
  PGLITE_DIR: "memory://",
  STORAGE_DIR: ".data/e2e-blobs",
  OPENAI_API_KEY: "",
  FDC_API_KEY: "",
  YOUTUBE_API_KEY: "",
  BLOB_READ_WRITE_TOKEN: "",
  BLOB_STORE_ID: "",
};
