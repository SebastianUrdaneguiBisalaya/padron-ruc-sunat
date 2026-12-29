import { z } from "zod";

const rucSchema = z.string().regex(/^[0-9]{11}$/);
const taxpayerSchema = z
  .object({
    ruc: rucSchema,
    name: z.string().min(1),
    status: z.string().min(1),
    condition: z.string().nullable(),
    ubigeo: z.string().nullable(),
    street_type: z.string().nullable(),
    street_name: z.string().nullable(),
    zone_code: z.string().nullable(),
    zone_type: z.string().nullable(),
    number: z.string().nullable(),
    interior: z.string().nullable(),
    lot: z.string().nullable(),
    apartment: z.string().nullable(),
    block: z.string().nullable(),
    kilometer: z.string().nullable(),
  })
  .transform(({ street_type, street_name, zone_code, zone_type, ...rest }) => ({
    ...rest,
    streetType: street_type,
    streetName: street_name,
    zoneCode: zone_code,
    zoneType: zone_type,
  }));
export interface Taxpayer {
  ruc: string;
  name: string;
  status: string;
  condition: string | null;
  ubigeo: string | null;
  streetType: string | null;
  streetName: string | null;
  zoneCode: string | null;
  zoneType: string | null;
  number: string | null;
  interior: string | null;
  lot: string | null;
  apartment: string | null;
  block: string | null;
  kilometer: string | null;
}

const idSchema = z.string().regex(/^[0-9a-f]{32}$/);
const keySchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  scope: z.enum(["read", "write"]),
});
const createdSchema = keySchema.extend({ secret: z.string().min(1) });
export type Scope = "read" | "write";
export interface Key {
  id: string;
  name: string;
  scope: Scope;
}
export interface CreatedKey extends Key {
  secret: string;
}

export class APIError extends Error {
  constructor(public readonly status: number) {
    super(`Unexpected API response (HTTP ${status})`);
  }
}
export class NetworkError extends Error {}

export interface ClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", abort, { once: true });
  });
}

export class Client {
  constructor(
    private readonly apiKey: string,
    private readonly options: ClientOptions = {},
  ) {}
  async lookup(ruc: string, signal?: AbortSignal): Promise<Taxpayer> {
    if (!rucSchema.safeParse(ruc).success) throw new TypeError("Invalid RUC");
    const data = await this.request("GET", "/v1/ruc/" + ruc, 200, signal);
    const result = taxpayerSchema.safeParse(data);
    if (!result.success || result.data.ruc !== ruc) throw new APIError(200);
    return result.data;
  }
  async createKey(name: string, scope: Scope, signal?: AbortSignal): Promise<CreatedKey> {
    const data = await this.request(
      "POST",
      "/v1/keys",
      201,
      signal,
      JSON.stringify({ name, scope }),
    );
    const result = createdSchema.safeParse(data);
    if (!result.success) throw new APIError(201);
    return result.data;
  }
  async listKeys(signal?: AbortSignal): Promise<Key[]> {
    const data = await this.request("GET", "/v1/keys", 200, signal);
    const result = z.array(keySchema).safeParse(data);
    if (!result.success) throw new APIError(200);
    return result.data;
  }
  async revokeKey(id: string, signal?: AbortSignal): Promise<void> {
    if (!idSchema.safeParse(id).success) throw new TypeError("Invalid key ID");
    await this.request("DELETE", "/v1/keys/" + id, 204, signal);
  }
  private async request(
    method: string,
    path: string,
    status: number,
    signal?: AbortSignal,
    body?: string,
  ): Promise<unknown> {
    const base = (this.options.baseUrl ?? "http://127.0.0.1:8080").replace(/\/+$/, "");
    const timeout = this.options.timeoutMs ?? 10000;
    const send = this.options.fetch ?? globalThis.fetch;
    // Retry only after the previous request and its backoff have finished.
    /* oxlint-disable no-await-in-loop */
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      const deadline = AbortSignal.timeout(timeout);
      let wait = 0;
      try {
        const res = await send(base + path, {
          method,
          redirect: "manual",
          headers: {
            Authorization: "Bearer " + this.apiKey,
            ...(body ? { "Content-Type": "application/json" } : {}),
          },
          body: body ?? null,
          signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
        });
        if (res.status === status) {
          if (status === 204) return;
          const text = await res.text();
          try {
            return JSON.parse(text) as unknown;
          } catch {
            throw new APIError(status);
          }
        }
        const raw = res.headers.get("Retry-After");
        if (raw)
          wait = /^\d+$/.test(raw)
            ? Number(raw) * 1000
            : Math.max(0, Date.parse(raw) - Date.now()) || 0;
        await res.body?.cancel();
        throw new APIError(res.status);
      } catch (error) {
        signal?.throwIfAborted();
        const failure =
          error instanceof APIError ? error : new NetworkError("Request failed", { cause: error });
        if (
          method === "POST" ||
          attempt === 2 ||
          wait > timeout ||
          (failure instanceof APIError && failure.status !== 429 && failure.status < 500)
        )
          throw failure;
      }
      await sleep(Math.max(wait, 100 * 2 ** attempt + Math.random() * 100), signal);
    }
    /* oxlint-enable no-await-in-loop */
  }
}
