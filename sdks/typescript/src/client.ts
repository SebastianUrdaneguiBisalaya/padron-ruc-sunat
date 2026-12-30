import { z } from "zod";

import { APIError, InvalidRUCError, NetworkError, isTemporary, responseError } from "./errors.ts";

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
/** A taxpayer as SUNAT publishes it. A value that SUNAT leaves empty is null. */
export interface Taxpayer {
  ruc: string;
  name: string;
  /** For example `ACTIVO`. SUNAT cuts it to 20 characters. */
  status: string;
  /** Condition of the address, for example `HABIDO`. */
  condition: string | null;
  /** Code of the district, with its leading zeros. */
  ubigeo: string | null;
  streetType: string | null;
  streetName: string | null;
  zoneCode: string | null;
  zoneType: string | null;
  /** Not always a number: it may be `S/N`. */
  number: string | null;
  interior: string | null;
  lot: string | null;
  apartment: string | null;
  block: string | null;
  kilometer: string | null;
}

const resultsSchema = z.object({
  results: z.array(
    z.discriminatedUnion("status", [
      z.object({ ruc: z.string(), status: z.literal("found"), taxpayer: taxpayerSchema }),
      z.object({
        ruc: z.string(),
        status: z.enum(["not_found", "invalid"]),
        taxpayer: z.null(),
      }),
    ]),
  ),
});
/** What happened with one RUC of a lookup of several. Only `found` has a taxpayer. */
export type LookupResult =
  | { ruc: string; status: "found"; taxpayer: Taxpayer }
  /** `invalid` means that it is not eleven digits. */
  | { ruc: string; status: "not_found" | "invalid"; taxpayer: null };

const pageSchema = z
  .object({
    items: z.array(taxpayerSchema),
    count: z.int().nonnegative(),
    total: z.int().nonnegative(),
  })
  .refine((page) => page.count === page.items.length);
/** Part of the registry, in ascending RUC order. */
export interface TaxpayerPage {
  items: Taxpayer[];
  /** Number of items in this page. */
  count: number;
  /** Number of taxpayers in the registry, or of matches in all the pages of a search. */
  total: number;
}
export interface ListTaxpayersOptions {
  /** Items per page, from 1 to 100. Default: 50. */
  limit?: number;
  /** Taxpayers to skip. A deep offset is slow. It cannot be combined with `after`. */
  offset?: number;
  /** Return only greater RUCs. The fast way to read the whole registry. */
  after?: string;
  /**
   * Return only the taxpayers whose name has all these words, in any order. Case and
   * accents do not matter. Three or more characters also match the start of a word.
   */
  search?: string;
}

const progressSchema = z
  .object({
    stage: z.enum(["downloading", "verifying", "loading", "indexing"]),
    percent: z.number().nullable(),
    bytes_received: z.int().nonnegative(),
    bytes_total: z.int().nullable(),
    rows_loaded: z.int().nonnegative(),
    rows_rejected: z.int().nonnegative(),
  })
  .transform((progress) => ({
    stage: progress.stage,
    percent: progress.percent,
    bytesReceived: progress.bytes_received,
    bytesTotal: progress.bytes_total,
    rowsLoaded: progress.rows_loaded,
    rowsRejected: progress.rows_rejected,
  }));
/** What a running sync is doing, in this order. */
export type SyncStage = "downloading" | "verifying" | "loading" | "indexing";
/** How far a running sync has got. */
export interface SyncProgress {
  stage: SyncStage;
  /** Of the stage. Null when it cannot be measured. */
  percent: number | null;
  /** It goes back if the download has to start again. */
  bytesReceived: number;
  /** Null while the size of the file is unknown. */
  bytesTotal: number | null;
  /** Rows that lookups do not see until the sync succeeds. */
  rowsLoaded: number;
  rowsRejected: number;
}

const syncSchema = z
  .object({
    status: z.enum(["running", "succeeded", "unchanged", "failed"]),
    started_at: z.iso.datetime({ offset: true }),
    finished_at: z.iso.datetime({ offset: true }).nullable(),
    rows_loaded: z.int().nonnegative(),
    rows_rejected: z.int().nonnegative(),
    error: z.string().nullable(),
    progress: progressSchema.nullable(),
  })
  .transform((sync) => ({
    status: sync.status,
    startedAt: new Date(sync.started_at),
    finishedAt: sync.finished_at === null ? null : new Date(sync.finished_at),
    rowsLoaded: sync.rows_loaded,
    rowsRejected: sync.rows_rejected,
    error: sync.error,
    progress: sync.progress,
  }));
/** "unchanged" means that SUNAT had not published a new file. */
export type SyncStatus = "running" | "succeeded" | "unchanged" | "failed";
/** State of a sync of the registry. */
export interface Sync {
  status: SyncStatus;
  startedAt: Date;
  /** Null while the sync is running. */
  finishedAt: Date | null;
  /** 0 unless this sync replaced the data. */
  rowsLoaded: number;
  rowsRejected: number;
  /** Null unless the sync failed. */
  error: string | null;
  /** Null unless the sync is running. */
  progress: SyncProgress | null;
}

const actorSchema = z.object({
  source: z.enum(["startup", "schedule", "api_key", "member"]),
  identity: z.string().optional(),
  name: z.string().optional(),
});
const historySchema = z.object({
  items: z.array(z.intersection(syncSchema, z.object({ actor: actorSchema }))),
  total: z.int().nonnegative(),
});
const scheduleSchema = z
  .object({
    expression: z.string(),
    timezone: z.string(),
    next_run: z.iso.datetime({ offset: true }),
  })
  .transform(({ expression, timezone, next_run }) => ({
    expression,
    timezone,
    nextRun: new Date(next_run),
  }));
export interface ListSyncsOptions {
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}
export interface SyncSchedule {
  expression: string;
  timezone: string;
  nextRun: Date;
}
export interface SyncPage {
  items: (Sync & {
    actor: {
      source: "startup" | "schedule" | "api_key" | "member";
      identity?: string | undefined;
      name?: string | undefined;
    };
  })[];
  total: number;
}

const idSchema = z.string().regex(/^[0-9a-f]{32}$/);
// Version 0.1.0 of the API does not send the optional fields.
const dateSchema = z.iso
  .datetime({ offset: true })
  .nullish()
  .transform((date) => (date ? new Date(date) : null));
const keyFields = z.object({
  id: idSchema,
  name: z.string().min(1),
  scope: z.enum(["read", "write"]),
  owner: z
    .string()
    .nullish()
    .transform((owner) => owner ?? null),
  requests_per_minute: z
    .int()
    .positive()
    .nullish()
    .transform((limit) => limit ?? null),
  expires_at: dateSchema,
  created_at: dateSchema,
  last_used_at: dateSchema,
  revoked_at: dateSchema,
});
const toKey = (key: z.output<typeof keyFields>): Key => ({
  id: key.id,
  name: key.name,
  scope: key.scope,
  owner: key.owner,
  requestsPerMinute: key.requests_per_minute,
  expiresAt: key.expires_at,
  createdAt: key.created_at,
  lastUsedAt: key.last_used_at,
  revokedAt: key.revoked_at,
});
const keySchema = keyFields.transform(toKey);
const createdSchema = keyFields
  .extend({ secret: z.string().min(1) })
  .transform((key) => ({ ...toKey(key), secret: key.secret }));
/** `write` includes `read` and allows starting syncs. */
export type Scope = "read" | "write";
/** An API key, without its secret. */
export interface Key {
  id: string;
  name: string;
  scope: Scope;
  /** Who uses the key. Null if it belongs to nobody in particular. */
  owner: string | null;
  /** Null without a limit. */
  requestsPerMinute: number | null;
  /** Null if the key does not expire. */
  expiresAt: Date | null;
  /** Null for keys created by version 0.1.0 of the API. */
  createdAt: Date | null;
  /** Null if it has not been used. */
  lastUsedAt: Date | null;
  /** Null while the key is active. */
  revokedAt: Date | null;
}
export interface CreateKeyOptions {
  /**
   * Who uses the key, for example a user ID, to filter the usage. Up to 100 characters.
   * Leave it out for a key that several people share.
   */
  owner?: string;
  /** Up to 1000000. A key over its limit gets the status 429. Default: no limit. */
  requestsPerMinute?: number;
  /** When the key stops working. Default: never. */
  expiresAt?: Date;
}
export interface CreatedKey extends Key {
  /** What clients send as API key. It cannot be retrieved again. */
  secret: string;
}

const usageFields = z.object({
  requests: z.int().nonnegative(),
  errors: z.int().nonnegative(),
  rucs: z.int().nonnegative(),
  average_latency_ms: z.number().nonnegative().nullable(),
});
const toUsage = (usage: z.output<typeof usageFields>): Usage => ({
  requests: usage.requests,
  errors: usage.errors,
  rucs: usage.rucs,
  averageLatencyMs: usage.average_latency_ms,
});
const keyUsageFields = usageFields.extend({ key: keySchema });
const usagePageSchema = z
  .object({
    items: z.array(keyUsageFields.transform((item) => ({ ...toUsage(item), key: item.key }))),
    count: z.int().nonnegative(),
    total: z.int().nonnegative(),
  })
  .refine((page) => page.count === page.items.length);
const keyUsageSchema = keyUsageFields
  .extend({
    operations: z.array(
      usageFields
        .extend({ operation: z.string() })
        .transform((item) => ({ ...toUsage(item), operation: item.operation })),
    ),
    points: z.array(
      usageFields
        .extend({ start: z.iso.datetime({ offset: true }) })
        .transform((item) => ({ ...toUsage(item), start: new Date(item.start) })),
    ),
  })
  .transform((usage) => ({
    ...toUsage(usage),
    key: usage.key,
    operations: usage.operations,
    points: usage.points,
  }));
/** Requests added up. */
export interface Usage {
  requests: number;
  /** Requests that failed. A RUC that is not in the registry is not a failure. */
  errors: number;
  /** Well-formed RUCs looked up. Lists and searches do not count. */
  rucs: number;
  /** Null without requests. */
  averageLatencyMs: number | null;
}
export interface KeyUsage extends Usage {
  /** Active or revoked. */
  key: Key;
}
export interface UsagePage {
  items: KeyUsage[];
  /** Number of items in this page. */
  count: number;
  /** Number of keys in all the pages. */
  total: number;
}
export interface KeyUsageDetail extends KeyUsage {
  /** Only the operations with requests, such as `lookup` or `search`. */
  operations: (Usage & { operation: string })[];
  /** Every day or hour of the range in order, also those without requests. */
  points: (Usage & { start: Date })[];
}
/** Up to 12 months. Default: the last 30 days. */
export interface UsageRange {
  /** First day, for example `2026-12-01`. Default: 29 days before the last one. */
  from?: string;
  /** Last day, which is included. Default: today. */
  to?: string;
  /** IANA time zone of the days, for example `America/Lima`. Default: `UTC`. */
  timezone?: string;
}
export interface ListUsageOptions extends UsageRange {
  /** Return only the keys with exactly this owner. */
  owner?: string;
  /** Items per page, from 1 to 100. Default: 50. */
  limit?: number;
  /** Keys to skip. */
  offset?: number;
}
export interface KeyUsageOptions extends UsageRange {
  /** Size of each point. `hour` allows up to 31 days. Default: `day`. */
  interval?: "day" | "hour";
}

const mcpClientPageSchema = z
  .object({
    items: z.array(
      z
        .object({
          name: z.string().nullable(),
          version: z.string().nullable(),
          last_used_at: z.iso.datetime({ offset: true }),
          key: keySchema,
        })
        .transform(({ last_used_at, ...rest }) => ({
          ...rest,
          lastUsedAt: new Date(last_used_at),
        })),
    ),
    count: z.int().nonnegative(),
    total: z.int().nonnegative(),
  })
  .refine((page) => page.count === page.items.length);
/** An MCP client that used a key. It declares its own name and version: they prove nothing. */
export interface McpClient {
  /** Null if the client did not declare it. */
  name: string | null;
  /** Null if the client did not declare it. */
  version: string | null;
  lastUsedAt: Date;
  key: Key;
}
export interface McpClientPage {
  items: McpClient[];
  /** Number of items in this page. */
  count: number;
  /** Number of clients in all the pages. */
  total: number;
}
export interface ListMcpClientsOptions {
  /** Return only the clients of the keys with exactly this owner. */
  owner?: string;
  /** Items per page, from 1 to 100. Default: 50. */
  limit?: number;
  /** Clients to skip. */
  offset?: number;
}

export interface ClientOptions {
  /** Address of the deployment. Default: `http://127.0.0.1:8080`. */
  baseUrl?: string;
  /** Limit of each attempt, in milliseconds. Default: 10000. */
  timeoutMs?: number;
  /** Replaces the global `fetch`, for example to use a proxy. */
  fetch?: typeof fetch;
}

function withQuery(path: string, values: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined) query.set(name, String(value));
  }
  return query.size ? path + "?" + String(query) : path;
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

/** Milliseconds that the Retry-After header asks for, or 0. */
function retryAfter(res: Response): number {
  const raw = res.headers.get("Retry-After");
  if (!raw) return 0;
  return /^\d+$/.test(raw) ? Number(raw) * 1000 : Math.max(0, Date.parse(raw) - Date.now()) || 0;
}

/** Yields the complete lines of a stream. */
async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop
      const { done, value } = await reader.read();
      if (done) return;
      const lines = (rest + decoder.decode(value, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      yield* lines;
    }
  } finally {
    // The connection may be broken already.
    await reader.cancel().catch(() => undefined);
  }
}

const watchAttempts = 5;

/** A failure of a stream that connecting again may fix. Never leaves this module. */
class StreamError extends Error {
  constructor(
    readonly failure: unknown,
    readonly wait: number,
  ) {
    super("The stream failed");
  }
}

function networkFailure(cause: unknown): never {
  throw new StreamError(new NetworkError("Request failed", { cause }), 0);
}

function parseEvent(data: string): Sync {
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    throw new APIError(200);
  }
  const result = syncSchema.safeParse(json);
  if (!result.success) throw new APIError(200);
  return result.data;
}

/**
 * Client of a peru-ruc-lookup deployment.
 *
 * Every method fails with an APIError or one of its subclasses, or with a
 * NetworkError. If its `signal` is aborted, it fails with the reason of the signal.
 * Network failures and the statuses 429 and 5xx are tried up to 3 times, except when
 * starting a sync or creating a key, which are never repeated.
 */
export class Client {
  // Private at run time too, so that printing the client does not show the key.
  readonly #apiKey: string;
  readonly #base: string;
  readonly #timeout: number;
  readonly #fetch: typeof fetch | undefined;

  constructor(apiKey: string, options: ClientOptions = {}) {
    this.#apiKey = apiKey;
    this.#base = (options.baseUrl ?? "http://127.0.0.1:8080").replace(/\/+$/, "");
    this.#timeout = options.timeoutMs ?? 10000;
    this.#fetch = options.fetch;
  }

  /**
   * Returns the taxpayer with a RUC of eleven digits. Fails with InvalidRUCError if
   * it is malformed, and with NotFoundError if it is not in the registry.
   */
  async lookup(ruc: string, signal?: AbortSignal): Promise<Taxpayer> {
    if (!rucSchema.safeParse(ruc).success) throw new InvalidRUCError();
    const data = await this.#request("GET", "/v1/ruc/" + ruc, 200, signal);
    const result = taxpayerSchema.safeParse(data);
    if (!result.success || result.data.ruc !== ruc) throw new APIError(200);
    return result.data;
  }

  /**
   * Looks up from 1 to 100 RUCs in one request. Returns one result for each, in the same
   * order: an invalid or missing RUC does not affect the others, and is not an error.
   */
  async lookupMany(rucs: readonly string[], signal?: AbortSignal): Promise<LookupResult[]> {
    const body = JSON.stringify({ rucs });
    const data = await this.#request("POST", "/v1/ruc/batch", 200, signal, body, true);
    const results = resultsSchema.safeParse(data).data?.results;
    const matches = results?.every(
      ({ ruc, status, taxpayer }, i) =>
        status === "invalid" || (ruc === rucs[i] && (taxpayer?.ruc ?? ruc) === ruc),
    );
    if (!matches || results?.length !== rucs.length) throw new APIError(200);
    return results;
  }

  /**
   * Returns a page of the registry, or of a search, in ascending RUC order. Fails with InvalidRUCError if
   * `after` is malformed, and with the code `invalid_query` if another option is not valid.
   */
  async listTaxpayers(
    options: ListTaxpayersOptions = {},
    signal?: AbortSignal,
  ): Promise<TaxpayerPage> {
    const { limit, offset, after, search } = options;
    if (after !== undefined && !rucSchema.safeParse(after).success) throw new InvalidRUCError();
    const path = withQuery("/v1/ruc", { limit, offset, after, search });
    const result = pageSchema.safeParse(await this.#request("GET", path, 200, signal));
    if (!result.success) throw new APIError(200);
    return result.data;
  }

  /**
   * Starts a sync in the background. Needs the `write` scope. Fails with the code
   * `sync_running` if there is one already.
   */
  async startSync(signal?: AbortSignal): Promise<Sync> {
    return this.#sync("POST", "/v1/syncs", 202, signal);
  }

  /** Start on behalf of a member with the owner key. */
  async startSyncAs(member: string, signal?: AbortSignal): Promise<Sync> {
    const result = syncSchema.safeParse(
      await this.#request("POST", "/v1/syncs", 202, signal, JSON.stringify({ member })),
    );
    if (!result.success) throw new APIError(202);
    return result.data;
  }
  /** Newest first, including both dates in Lima. */
  async listSyncs(options: ListSyncsOptions = {}, signal?: AbortSignal): Promise<SyncPage> {
    const { from, to, limit, offset } = options;
    const result = historySchema.safeParse(
      await this.#request("GET", withQuery("/v1/syncs", { from, to, limit, offset }), 200, signal),
    );
    if (!result.success) throw new APIError(200);
    return result.data;
  }
  async getSyncSchedule(signal?: AbortSignal): Promise<SyncSchedule> {
    return this.#schedule("GET", signal);
  }
  async updateSyncSchedule(
    expression: string,
    timezone: string,
    signal?: AbortSignal,
  ): Promise<SyncSchedule> {
    return this.#schedule("PUT", signal, JSON.stringify({ expression, timezone }));
  }
  async #schedule(method: string, signal?: AbortSignal, body?: string): Promise<SyncSchedule> {
    const result = scheduleSchema.safeParse(
      await this.#request(method, "/v1/syncs/schedule", 200, signal, body),
    );
    if (!result.success) throw new APIError(200);
    return result.data;
  }

  /** Returns the running or most recent sync. Fails with NotFoundError if there is none. */
  async latestSync(signal?: AbortSignal): Promise<Sync> {
    return this.#sync("GET", "/v1/syncs/latest", 200, signal);
  }

  /**
   * Yields the state of the running sync about once per second, and ends after its
   * final state. If no sync is running it yields only the most recent one, and it
   * fails with NotFoundError if there is none.
   *
   * It reconnects when the connection is cut, and gives up after 5 failures in a row.
   * The timeout applies to the wait for each state, not to the whole call.
   */
  async *watchSync(signal?: AbortSignal): AsyncGenerator<Sync, void> {
    let failures = 0;
    // Each connection starts after the previous one has ended.
    /* oxlint-disable no-await-in-loop */
    for (;;) {
      let wait = 0;
      let failure: unknown;
      try {
        for await (const sync of this.#events(signal)) {
          failures = 0;
          yield sync;
          if (sync.status !== "running") return;
        }
        failure = new NetworkError("The stream was cut");
      } catch (error) {
        signal?.throwIfAborted();
        if (!(error instanceof StreamError)) throw error;
        ({ failure, wait } = error);
      }
      if (++failures === watchAttempts) throw failure;
      await sleep(Math.max(wait, 500 * 2 ** (failures - 1) + Math.random() * 100), signal);
    }
    /* oxlint-enable no-await-in-loop */
  }

  /** Creates a key and returns its secret, only this once. Needs the owner key. */
  async createKey(
    name: string,
    scope: Scope,
    options: CreateKeyOptions = {},
    signal?: AbortSignal,
  ): Promise<CreatedKey> {
    const data = await this.#request(
      "POST",
      "/v1/keys",
      201,
      signal,
      JSON.stringify({
        name,
        scope,
        owner: options.owner,
        requests_per_minute: options.requestsPerMinute,
        expires_at: options.expiresAt,
      }),
    );
    const result = createdSchema.safeParse(data);
    if (!result.success) throw new APIError(201);
    return result.data;
  }

  /** Returns the keys that are not revoked, without their secrets. Needs the owner key. */
  async listKeys(signal?: AbortSignal): Promise<Key[]> {
    const data = await this.#request("GET", "/v1/keys", 200, signal);
    const result = z.array(keySchema).safeParse(data);
    if (!result.success) throw new APIError(200);
    return result.data;
  }

  /** Revokes a key. It does not fail if the key no longer exists. Needs the owner key. */
  async revokeKey(id: string, signal?: AbortSignal): Promise<void> {
    if (!idSchema.safeParse(id).success) throw new TypeError("Invalid key ID");
    await this.#request("DELETE", "/v1/keys/" + id, 204, signal);
  }

  /**
   * Returns a page of the keys, active and revoked, with their usage. Needs the owner key.
   * Fails with the code `invalid_query` if an option is not valid.
   */
  async listUsage(options: ListUsageOptions = {}, signal?: AbortSignal): Promise<UsagePage> {
    const { from, to, timezone, owner, limit, offset } = options;
    const path = withQuery("/v1/usage", { from, to, timezone, owner, limit, offset });
    const result = usagePageSchema.safeParse(await this.#request("GET", path, 200, signal));
    if (!result.success) throw new APIError(200);
    return result.data;
  }

  /**
   * Returns the usage of a key over time. Needs the owner key. Fails with NotFoundError if
   * there is no such key, or if it was revoked more than 12 months ago.
   */
  async keyUsage(
    id: string,
    options: KeyUsageOptions = {},
    signal?: AbortSignal,
  ): Promise<KeyUsageDetail> {
    if (!idSchema.safeParse(id).success) throw new TypeError("Invalid key ID");
    const { from, to, timezone, interval } = options;
    const path = withQuery("/v1/usage/" + id, { from, to, timezone, interval });
    const result = keyUsageSchema.safeParse(await this.#request("GET", path, 200, signal));
    if (!result.success) throw new APIError(200);
    return result.data;
  }

  /**
   * Returns a page of the MCP clients that used each key, from the last to the first. Needs
   * the owner key. Fails with the code `invalid_query` if an option is not valid.
   */
  async listMcpClients(
    options: ListMcpClientsOptions = {},
    signal?: AbortSignal,
  ): Promise<McpClientPage> {
    const { owner, limit, offset } = options;
    const path = withQuery("/v1/mcp-clients", { owner, limit, offset });
    const result = mcpClientPageSchema.safeParse(await this.#request("GET", path, 200, signal));
    if (!result.success) throw new APIError(200);
    return result.data;
  }

  async #sync(method: string, path: string, status: number, signal?: AbortSignal): Promise<Sync> {
    const result = syncSchema.safeParse(await this.#request(method, path, status, signal));
    if (!result.success) throw new APIError(status);
    return result.data;
  }

  /** Reads one stream. Throws a StreamError if connecting again may help. */
  async *#events(signal?: AbortSignal): AsyncGenerator<Sync, void> {
    signal?.throwIfAborted();
    const timeout = this.#timeout;
    const send = this.#fetch ?? globalThis.fetch;
    const idle = new AbortController();
    const abort = () => idle.abort(new Error("Timed out"));
    let timer = setTimeout(abort, timeout);
    try {
      const res = await send(this.#base + "/v1/syncs/latest/events", {
        redirect: "manual",
        headers: { Authorization: "Bearer " + this.#apiKey, Accept: "text/event-stream" },
        signal: signal ? AbortSignal.any([signal, idle.signal]) : idle.signal,
      }).catch(networkFailure);
      if (res.status !== 200 || !res.body) {
        const failure = await responseError(res);
        const wait = retryAfter(res);
        if (wait > timeout || !isTemporary(failure)) throw failure;
        throw new StreamError(failure, wait);
      }
      const lines = readLines(res.body);
      try {
        for (;;) {
          // oxlint-disable-next-line no-await-in-loop
          const line = await lines.next().catch(networkFailure);
          if (line.done) return;
          // The API sends each state in a single line.
          if (!line.value.startsWith("data:")) continue;
          clearTimeout(timer); // the caller may take its time
          yield parseEvent(line.value.slice(5));
          timer = setTimeout(abort, timeout);
        }
      } finally {
        await lines.return();
      }
    } finally {
      clearTimeout(timer);
    }
  }

  async #request(
    method: string,
    path: string,
    status: number,
    signal?: AbortSignal,
    body?: string,
    retry = method !== "POST",
  ): Promise<unknown> {
    const timeout = this.#timeout;
    const send = this.#fetch ?? globalThis.fetch;
    // Retry only after the previous request and its backoff have finished.
    /* oxlint-disable no-await-in-loop */
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      const deadline = AbortSignal.timeout(timeout);
      let wait = 0;
      try {
        const res = await send(this.#base + path, {
          method,
          redirect: "manual",
          headers: {
            Authorization: "Bearer " + this.#apiKey,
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
        wait = retryAfter(res);
        throw await responseError(res);
      } catch (error) {
        signal?.throwIfAborted();
        const failure =
          error instanceof APIError || error instanceof InvalidRUCError
            ? error
            : new NetworkError("Request failed", { cause: error });
        if (!retry || attempt === 2 || wait > timeout || !isTemporary(failure)) throw failure;
      }
      await sleep(Math.max(wait, 100 * 2 ** attempt + Math.random() * 100), signal);
    }
    /* oxlint-enable no-await-in-loop */
  }
}
