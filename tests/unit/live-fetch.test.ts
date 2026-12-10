// The live fetch transport's limits, exercised against a server on this machine.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLiveTransport, MAX_BYTES } from "@/lib/adapters/fetcher/live";
import { isPublicAddress } from "@/lib/adapters/fetcher/safe-url";

let server: http.Server;
let port: number;

beforeAll(async () => {
  server = http.createServer((request, response) => {
    const html = { "content-type": "text/html; charset=utf-8" };
    if (request.url === "/ok") return response.writeHead(200, html).end("<p>hello</p>");
    if (request.url === "/moved") return response.writeHead(302, { location: "/ok" }).end();
    if (request.url === "/to-metadata") {
      return response.writeHead(302, { location: "http://169.254.169.254/latest" }).end();
    }
    if (request.url === "/big") {
      // Chunked, so there is no content-length to check up front.
      response.writeHead(200, html);
      response.write("x".repeat(MAX_BYTES));
      return response.end("x");
    }
    if (request.url === "/bomb") {
      return response.writeHead(200, { ...html, "content-encoding": "gzip" }).end(gzipSync("x".repeat(MAX_BYTES + 1)));
    }
    if (request.url === "/image") return response.writeHead(200, { "content-type": "image/png" }).end("png");
    if (request.url === "/missing") return response.writeHead(404, html).end();
    // /slow never answers
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

// Pretend "site.test" is a public host that happens to be this machine.
const transport = createLiveTransport({
  timeoutMs: 500,
  checkUrl: (raw) => {
    const url = new URL(raw);
    if (url.hostname !== "site.test") throw Object.assign(new Error("blocked"), { reason: "blocked" });
    return url;
  },
  isAllowedAddress: () => true,
  resolve: async () => [{ address: "127.0.0.1", family: 4 }],
});
const get = (path: string) => transport(new URL(`http://site.test:${port}${path}`));

describe("live fetch transport", () => {
  it("reads a page and follows redirects", async () => {
    expect((await get("/ok")).body).toBe("<p>hello</p>");
    expect((await get("/moved")).finalUrl).toBe(`http://site.test:${port}/ok`);
  });

  it("checks every redirect target", async () => {
    await expect(get("/to-metadata")).rejects.toThrow();
  });

  it.each([
    ["/big", "too_large"],
    ["/bomb", "too_large"],
    ["/image", "content_type"],
    ["/missing", "status"],
    ["/slow", "timeout"],
  ])("fails %s as %s", async (path, reason) => {
    await expect(get(path)).rejects.toMatchObject({ reason });
  });

  it("refuses a public-looking host name that resolves to a private address", async () => {
    const guarded = createLiveTransport({ resolve: async () => [{ address: "127.0.0.1", family: 4 }] });
    await expect(guarded(new URL(`http://sneaky.example.com:${port}/ok`))).rejects.toMatchObject({ reason: "blocked" });
  });

  it("knows public from private addresses", () => {
    for (const address of ["93.184.216.34", "8.8.8.8", "2606:4700::1111"]) expect(isPublicAddress(address)).toBe(true);
    for (const address of ["0.0.0.0", "100.64.0.1", "172.31.255.255", "224.0.0.1", "::", "fe80::1", "64:ff9b::a00:1"]) {
      expect(isPublicAddress(address)).toBe(false);
    }
  });
});
