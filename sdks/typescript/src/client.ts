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
export type SyncStage = "downloading" | "verifying" | "loading" | "indexing";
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
    readonly failure: Error,
    readonly wait: number,
  ) {
    super(failure.message);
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
  /** Starts a sync in the background. Fails with status 409 if one is running. */
  async startSync(signal?: AbortSignal): Promise<Sync> {
    return this.sync("POST", "/v1/syncs", 202, signal);
  }
  /** Returns the running or most recent sync. Fails with status 404 if there is none. */
  async latestSync(signal?: AbortSignal): Promise<Sync> {
    return this.sync("GET", "/v1/syncs/latest", 200, signal);
  }
  /**
   * Yields the state of the running sync about once per second, and ends after its
   * final state. If no sync is running it yields only the most recent one, and it
   * fails with status 404 if there is none.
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
      let failure: Error;
      try {
        for await (const sync of this.events(signal)) {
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
  private async sync(
    method: string,
    path: string,
    status: number,
    signal?: AbortSignal,
  ): Promise<Sync> {
    const result = syncSchema.safeParse(await this.request(method, path, status, signal));
    if (!result.success) throw new APIError(status);
    return result.data;
  }
  /** Reads one stream. Throws a StreamError if connecting again may help. */
  private async *events(signal?: AbortSignal): AsyncGenerator<Sync, void> {
    signal?.throwIfAborted();
    const timeout = this.options.timeoutMs ?? 10000;
    const send = this.options.fetch ?? globalThis.fetch;
    const idle = new AbortController();
    const abort = () => idle.abort(new Error("Timed out"));
    let timer = setTimeout(abort, timeout);
    try {
      const res = await send(this.base() + "/v1/syncs/latest/events", {
        redirect: "manual",
        headers: { Authorization: "Bearer " + this.apiKey, Accept: "text/event-stream" },
        signal: signal ? AbortSignal.any([signal, idle.signal]) : idle.signal,
      }).catch(networkFailure);
      if (res.status !== 200 || !res.body) {
        await res.body?.cancel();
        const failure = new APIError(res.status);
        const wait = retryAfter(res);
        if (wait > timeout || (res.status !== 429 && res.status < 500)) throw failure;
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
  private base(): string {
    return (this.options.baseUrl ?? "http://127.0.0.1:8080").replace(/\/+$/, "");
  }
  private async request(
    method: string,
    path: string,
    status: number,
    signal?: AbortSignal,
    body?: string,
  ): Promise<unknown> {
    const base = this.base();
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
        wait = retryAfter(res);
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
