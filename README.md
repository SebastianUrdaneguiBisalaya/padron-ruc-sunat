# Padrón RUC SUNAT

## Configure API keys

Copy `.env.example` to `.env` and set `API_ADMIN_KEY` to the output of
`openssl rand -hex 32`. The API requires at least 32 printable ASCII characters
without spaces. Run `make up` to start Docker Compose. For `make dev-api`,
export the variable in your shell first.

Only `GET /healthz` is public. Use HTTPS outside localhost. Send the owner
key as `Authorization: Bearer <key>` to manage issued keys.

| Request | Result |
| --- | --- |
| `POST /v1/keys` with `{"name":"billing","scope":"read"}` | Returns the ID, name, scope and one-time secret. Save the secret immediately. |
| `GET /v1/keys` | Lists active issued keys without secrets. |
| `DELETE /v1/keys/{id}` | Revokes access on the next request. |

The `write` scope includes `read`. Neither scope can manage keys.
See the [OpenAPI contract](openapi.yaml) for response formats and errors.

The API stores metadata and SHA-256 digests beside the registry in
`<database path>.keys.db`. Preserve this file when moving the registry.
To rotate the owner key, change `API_ADMIN_KEY` and recreate the API container.
Issued keys remain valid.

## Look up a RUC

Use a key with at least `read` scope. Keep all 11 digits, including leading zeros.

```sh
curl -H "Authorization: Bearer $API_KEY" http://localhost:8080/v1/ruc/00123456789
```

A successful lookup returns all 15 fields. This example uses an invented taxpayer.

```json
{
  "ruc": "00123456789",
  "name": "CAFÉ PEÑA & LUNA",
  "status": "ACTIVO",
  "condition": "HABIDO",
  "ubigeo": "010101",
  "street_type": "AV.",
  "street_name": "LAS NUBES",
  "zone_code": null,
  "zone_type": null,
  "number": "S/N",
  "interior": null,
  "lot": null,
  "apartment": null,
  "block": null,
  "kilometer": null
}
```

An unknown RUC returns HTTP 404. Use the stable `code` to handle errors.

```json
{"code":"ruc_not_found","message":"RUC not found."}
```

A malformed RUC returns 400. Before the first successful sync, a valid lookup
returns 503 with `Retry-After: 120` (seconds).

## Start a sync

The registry is synced on `SYNC_SCHEDULE`. To start a sync at any other time, use
a key with `write` scope. It runs in the background.

```sh
curl -X POST -H "Authorization: Bearer $API_KEY" http://localhost:8080/v1/syncs
```

The API answers 202, or 409 if a sync is already running. Check its state with
`read` scope at `GET /v1/syncs/latest`.

```json
{
  "status": "succeeded",
  "started_at": "2026-12-28T11:00:00Z",
  "finished_at": "2026-12-28T11:05:12Z",
  "rows_loaded": 18608609,
  "rows_rejected": 1,
  "error": null,
  "progress": null
}
```

The status is `running`, `succeeded`, `unchanged` (SUNAT has not published a new
file) or `failed`. A failed sync keeps the previous data.

### Benchmark a local sync

Run `make bench` on an idle machine with at least 10 GB free in the temporary
directory. It downloads the registry once and writes a dated table in
`benchmarks/`. It uses temporary SQLite databases and ignores `DATABASE_URL`.

Set `BENCH_ZIP` to an existing archive to skip the download. To keep a new
download for a second run, use a new path on the same volume as `TMPDIR`.
Set `BENCH_HARDWARE` to the chip, core count, memory and OS for publication.
The command adds the Go version.

The sample contains the header and first million data lines, compressed again
before timing. Load includes decompression, parsing and inserts. Index includes
the last commit and publication. Total adds these times to verification and
any download. Each archive is verified once per run.

On December 29, 2026, an Apple M2 with 8 cores and 16 GiB of memory loaded
18,608,609 rows and rejected one. The 396,949,824-byte ZIP took 28.488 seconds
to download. That time depends mainly on SUNAT and the network. The second
run reused the ZIP. All times below are in seconds.

| Run | Workers | Verify | Load | Index | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Download](benchmarks/20261229-010550.txt) | 1 | 5.623 | 49.890 | 12.092 | 96.093 |
| Download | 2 | 5.623 | 48.171 | 12.300 | 94.582 |
| Download | 4 | 5.623 | 46.425 | 11.995 | 92.531 |
| [Cached](benchmarks/20261229-011154.txt) | 1 | 5.649 | 48.405 | 11.949 | 66.004 |
| Cached | 2 | 5.649 | 48.029 | 12.085 | 65.763 |
| Cached | 4 | 5.649 | 46.677 | 11.979 | 64.305 |

We kept `SYNC_WORKERS=4`. Four parsers loaded the full registry 1.35 to 1.75
seconds faster than two. Load times for those two settings varied by at most
0.26 seconds between runs.

### Follow a sync in real time

While a sync is running, `progress` says how far it has got:

```json
{
  "stage": "loading",
  "percent": 41.7,
  "bytes_received": 397312345,
  "bytes_total": 397312345,
  "rows_loaded": 7760000,
  "rows_rejected": 1
}
```

The stages are `downloading`, `verifying`, `loading` and `indexing`. The percentage
is that of the stage, and is `null` while indexing, which cannot be measured.

`GET /v1/syncs/latest/events` (`read` scope) sends the same object about once per
second as [Server-Sent Events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events),
until the sync ends. The SDKs read it with `watchSync` (TypeScript), `watch_sync`
(Python) and `WatchSync` (Go), which reconnect if the connection is cut.

```sh
curl -N -H "Authorization: Bearer $API_KEY" http://localhost:8080/v1/syncs/latest/events
```

To show the progress on a web page, **do not send the API key to the browser**:
anyone who opens the page could copy it. Let your own server add the key and pass
the stream on, and protect that route like the rest of your site. For example, with
Bun:

```ts
Bun.serve({
  idleTimeout: 30,
  routes: {
    "/progress": async (req) => {
      const upstream = await fetch("http://localhost:8080/v1/syncs/latest/events", {
        headers: { Authorization: `Bearer ${process.env.API_KEY}` },
        signal: req.signal,
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" },
      });
    },
  },
});
```

The page then needs no key:

```js
const events = new EventSource("/progress");
events.onmessage = ({ data }) => {
  const sync = JSON.parse(data);
  document.title = sync.progress
    ? `${sync.progress.stage} ${sync.progress.percent ?? ""}`
    : sync.status;
  // Otherwise the browser connects again when the stream ends.
  if (sync.status !== "running") events.close();
};
```

## Use it from an AI assistant

The optional MCP server gives AI assistants a tool, `lookup_ruc`, to look up a RUC.
To deploy it next to the API, set `COMPOSE_PROFILES=mcp` in `.env` and run `make up`,
or run `make up-mcp`. It listens on `http://localhost:3000/mcp`.

Give each assistant its own key with `read` scope. The MCP server forwards the key to
the API and stores none. A request without a valid key gets 401. For example, with
Claude Code:

```sh
claude mcp add --transport http padron-ruc http://localhost:3000/mcp \
  --header "Authorization: Bearer $API_KEY"
```

If you publish it under another host name, add that name to `MCP_ALLOWED_HOSTS`.
Outside Docker, `API_URL` is the address of the API, by default `http://127.0.0.1:8080`.
