import * as z from "zod";

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  API_URL: z.url({ protocol: /^https?$/ }).default("http://127.0.0.1:8080"),
  MCP_ALLOWED_HOSTS: z
    .string()
    .default("localhost,127.0.0.1")
    .transform((hosts) =>
      hosts
        .split(",")
        .map((host) => host.trim())
        .filter(Boolean),
    ),
});

/** Runtime settings of the MCP server. */
export interface Config {
  port: number;
  /** Address of the padron-ruc-sunat API. */
  apiUrl: string;
  allowedHosts: string[];
}

/** Validates the environment and throws when a variable is invalid. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = schema.parse(env);
  return { port: parsed.PORT, apiUrl: parsed.API_URL, allowedHosts: parsed.MCP_ALLOWED_HOSTS };
}
