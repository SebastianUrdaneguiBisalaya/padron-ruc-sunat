# Peruvian RUC Lookup: TypeScript SDK

Typed client for [Peruvian RUC Lookup](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup),
a self-hosted service that looks up Peruvian taxpayers by RUC, their 11-digit tax
identification number, in the registry published by SUNAT.

- Look up taxpayers, start and follow registry syncs, manage API keys, and see their usage.
- Validated responses, typed errors, and automatic retries when they are safe.
- ESM only, for Node.js 22 or later, Bun and Deno.

The SDK connects to your own deployment. To create one, follow the
[installation guide](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup#installation).

## Installation

```sh
npm install peru-ruc-lookup
```

With other tools, use `bun add peru-ruc-lookup`, `pnpm add peru-ruc-lookup` or
`deno add npm:peru-ruc-lookup`.

## Quick start

```ts
import { Client, NotFoundError } from "peru-ruc-lookup";

const client = new Client(process.env.API_KEY ?? "", {
  baseUrl: "http://127.0.0.1:8080",
});

try {
  const taxpayer = await client.lookup("20131312955");
  console.log(taxpayer.name, taxpayer.status, taxpayer.condition);
} catch (error) {
  if (!(error instanceof NotFoundError)) throw error;
  console.log("The RUC is not in the registry.");
}
```

Use the client only on a server. In a browser, anyone could copy the API key.

## Operations

| Method | Scope | Result |
| --- | --- | --- |
| `lookup(ruc)` | `read` | The taxpayer |
| `lookupMany(rucs)` | `read` | One result for each of up to 100 RUCs, in the same order |
| `listTaxpayers({ limit, offset, after, search })` | `read` | A page of the registry, or of a search by name, with its `items`, `count` and `total` |
| `latestSync()` | `read` | The state of the running or most recent sync |
| `watchSync()` | `read` | An async generator with the state of the running sync, until it ends |
| `startSync()` | `write` | The state of the sync that was started in the background |
| `createKey(name, scope, { owner, requestsPerMinute, expiresAt })` | Owner key | The new key, with its `secret` |
| `listKeys()` | Owner key | The keys that are not revoked, without their secrets |
| `revokeKey(id)` | Owner key | Nothing. It does not fail if the key no longer exists. |
| `listUsage({ from, to, timezone, owner, limit, offset })` | Owner key | A page of the active and revoked keys with their usage |
| `keyUsage(id, { from, to, timezone, interval })` | Owner key | The usage of a key by operation and by day or hour |
| `listMcpClients({ owner, limit, offset })` | Owner key | A page of the MCP clients that used each key, with the name and version that they declare |

The `write` scope includes `read`. The owner key is the `API_ADMIN_KEY` of the deployment,
and can use every operation.

### Taxpayer

Every value is text, exactly as SUNAT publishes it. `ruc`, `name` and `status` always have a
value. The other fields are `null` when the registry has none: `condition`, `ubigeo`,
`streetType`, `streetName`, `zoneCode`, `zoneType`, `number`, `interior`, `lot`,
`apartment`, `block` and `kilometer`.

Pass the RUC as a string to keep its leading zeros.

### Look up several taxpayers

`lookupMany` receives from 1 to 100 RUCs. An invalid or missing RUC does not affect the others:

```ts
for (const result of await client.lookupMany(["20131312955", "99999999999", "123"])) {
  if (result.status === "found") console.log(result.ruc, result.taxpayer.name);
  else console.log(result.ruc, result.status); // "not_found" or "invalid"
}
```

### List and search the registry

`listTaxpayers` returns taxpayers in ascending RUC order, 50 per page by default and up to 100.
Use `offset` to jump to a page. To read the whole registry, pass in `after` the last RUC of the
previous page, because a deep offset is slow:

```ts
let page = await client.listTaxpayers({ limit: 100 });
while (page.count > 0) {
  for (const taxpayer of page.items) console.log(taxpayer.ruc, taxpayer.name);
  const after = page.items.at(-1)?.ruc ?? "";
  page = await client.listTaxpayers({ limit: 100, after });
}
```

To find taxpayers by name, pass in `search` up to 10 words, in any order:

```ts
const { items, total } = await client.listTaxpayers({ search: "garcia lopez", limit: 20 });
```

The search ignores case, accents and punctuation. A word of three or more characters also
matches the start of a longer one, and `SAC` is the same as `S.A.C.`.

### Schedule and history

- `listSyncs(options)` returns runs with their actors, newest first, and the total. The optional filters
  (from, to, limit, offset) include both start dates in Lima. Use `YYYY-MM-DD` strings.
- `getSyncSchedule()` returns the expression, time zone and next run.
- `updateSyncSchedule(expression, timezone)` saves a five-field cron expression and IANA zone, with the `write` scope.
- `startSyncAs(member)` attributes a run to a member ID with the owner key. Starts are never retried.

### Follow a sync

```ts
await client.startSync();

for await (const sync of client.watchSync()) {
  console.log(sync.status, sync.progress?.stage, sync.progress?.percent);
}
```

`watchSync` reconnects if the connection is cut, and gives up after five failures in a row. If
no sync is running, it yields only the most recent one.

### Manage keys

```ts
const admin = new Client(process.env.API_ADMIN_KEY ?? "");

const key = await admin.createKey("billing", "read");
console.log(key.id, key.secret); // The secret cannot be retrieved again.

await admin.revokeKey(key.id);
```

A key can have a limit of requests per minute and an expiry date. By default it has neither:

```ts
await admin.createKey("partner", "read", {
  requestsPerMinute: 60,
  expiresAt: new Date("2027-12-31T23:59:59-05:00"),
});
```

### See the usage of the keys

The `owner` is optional: it says who uses the key, to filter the usage. Leave it out for a key
that several people share.

```ts
const key = await admin.createKey("billing", "read", { owner: "ana" });

const range = { from: "2026-12-01", to: "2026-12-31", timezone: "America/Lima" };
const page = await admin.listUsage({ ...range, owner: "ana" });
for (const item of page.items) console.log(item.key.name, item.requests, item.errors);

const usage = await admin.keyUsage(key.id, range);
for (const point of usage.points) console.log(point.start, point.requests);
```

Both days are included, and the range has up to 12 months. By default it is the last 30 days
in UTC. `interval: "hour"` returns a point for each hour, in up to 31 days.

## Errors

| Error | Cause |
| --- | --- |
| `InvalidRUCError` | The RUC does not have exactly 11 digits. It is checked before sending the request. |
| `NotFoundError` | The RUC or the key does not exist, or no sync has run yet |
| `UnauthorizedError` | The key is missing, unknown, revoked or expired |
| `ForbiddenError` | The key does not have the required scope |
| `APIError` | Any other unexpected response |
| `NetworkError` | The service could not be reached or did not answer in time. See `cause`. |

`NotFoundError`, `UnauthorizedError` and `ForbiddenError` extend `APIError`, which has the HTTP
`status` and the `code` of the service. Use `code` to tell errors apart, because messages may
change:

```ts
import { APIError } from "peru-ruc-lookup";

try {
  await client.startSync();
} catch (error) {
  if (!(error instanceof APIError && error.code === "sync_running")) throw error;
  console.log("A sync is already running.");
}
```

## Configuration

| Option | Default | Description |
| --- | --- | --- |
| `baseUrl` | `http://127.0.0.1:8080` | Address of the deployment |
| `timeoutMs` | `10000` | Limit of each attempt, in milliseconds. In `watchSync`, of the wait for each state. |
| `fetch` | The global `fetch` | Replacement for `fetch`, for example to use a proxy |

Requests that fail because of the network, or with HTTP 429 or 5xx, are tried up to three times.
The SDK waits longer after each attempt and respects `Retry-After`. If that wait is longer than the timeout, it fails
without waiting: a key over its limit gets an API error with status 429 and code `rate_limited`. `startSync` and
`createKey` are never repeated.

Every method accepts an `AbortSignal` as its last argument:

```ts
const taxpayer = await client.lookup("20131312955", AbortSignal.timeout(3000));
```

The SDK does not log, and does not read environment variables on its own.

## Links

- [Service documentation](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup#readme)
- [Report a problem](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/issues)
- [Report a vulnerability](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/blob/main/SECURITY.md)

This project is not affiliated with or endorsed by SUNAT.

## License

[MIT](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/blob/main/LICENSE)
