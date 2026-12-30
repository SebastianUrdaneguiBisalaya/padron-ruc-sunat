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

const idSchema = z.string().regex(/^[0-9a-f]{32}$/);
const keySchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  scope: z.enum(["read", "write"]),
});
const createdSchema = keySchema.extend({ secret: z.string().min(1) });
/** `write` includes `read` and allows starting syncs. */
export type Scope = "read" | "write";
/** An active API key, without its secret. */
export interface Key {
  id: string;
  name: string;
  scope: Scope;
}
export interface CreatedKey extends Key {
  /** What clients send as API key. It cannot be retrieved again. */
  secret: string;
}

export interface ClientOptions {
  /** Address of the deployment. Default: `http://127.0.0.1:8080`. */
  baseUrl?: string;
  /** Limit of each attempt, in milliseconds. Default: 10000. */
  timeoutMs?: number;
  /** Replaces the global `fetch`, for example to use a proxy. */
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
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries({ limit, offset, after, search })) {
      if (value !== undefined) query.set(name, String(value));
    }
    const path = query.size ? "/v1/ruc?" + String(query) : "/v1/ruc";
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
  async createKey(name: string, scope: Scope, signal?: AbortSignal): Promise<CreatedKey> {
    const data = await this.#request(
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

  /** Returns the active keys, without their secrets. Needs the owner key. */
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
