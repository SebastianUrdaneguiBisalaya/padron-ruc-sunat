import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";

const config = loadConfig(process.env);
const server = Bun.serve({
  port: config.port,
  // Bodies are read before checking the key. The largest call has 100 RUCs.
  maxRequestBodySize: 1024 * 1024,
  fetch: createApp(config),
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void server.stop());
}
