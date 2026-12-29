import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { expect, test } from "bun:test";

import { createApp } from "../src/app.ts";

const app = createApp(["mcp.test"]);

test("answers health checks", async () => {
  const response = await app(new Request("http://anything/healthz"));
  expect(response.status).toBe(200);
});

test("rejects hosts that are not allowed", async () => {
  const request = new Request("http://evil.test/mcp", {
    method: "POST",
    headers: { host: "evil.test" },
  });
  expect((await app(request)).status).toBe(403);
});

test("accepts an MCP client", async () => {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://mcp.test/mcp"), {
      fetch: (url, init) => {
        const headers = new Headers(init?.headers);
        headers.set("host", "mcp.test");
        return app(new Request(url, { ...init, headers }));
      },
    }),
  );
  expect(client.getServerVersion()?.name).toBe("padron-ruc-sunat");
  await client.close();
});
