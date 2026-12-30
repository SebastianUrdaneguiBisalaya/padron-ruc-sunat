import type { errorTexts } from "@peru-ruc-lookup/i18n/web/errors";
import { z } from "zod";

/** The code of an internal route, which has its text in `errors.ts`. */
export type ErrorCode = keyof (typeof errorTexts)["en"];

export class RequestError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(`The request failed: ${code}`);
    this.name = "RequestError";
    this.code = code;
  }
}

const failureSchema = z.object({ code: z.string() });

interface Options<T> {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: object;
  schema: z.ZodType<T>;
  signal?: AbortSignal;
}

/** Calls an internal route and checks its answer. Without a session, it goes to the sign-in. */
export async function request<T>(path: string, options: Options<T>): Promise<T> {
  const { method = "GET", body, schema, signal } = options;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(body && {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      ...(signal && { signal }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new RequestError("offline");
  }
  if (response.status === 401) window.location.assign("/sign-in");
  const data: unknown = await response.json().catch(() => undefined);
  if (!response.ok) throw new RequestError(failureSchema.safeParse(data).data?.code ?? "unknown");
  return schema.parse(data);
}
