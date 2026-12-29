import * as z from "zod";

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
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
  allowedHosts: string[];
}

/** Validates the environment and throws when a variable is invalid. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = schema.parse(env);
  return { port: parsed.PORT, allowedHosts: parsed.MCP_ALLOWED_HOSTS };
}
