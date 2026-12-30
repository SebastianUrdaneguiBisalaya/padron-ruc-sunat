# Peruvian RUC Lookup Service

Self-hosted service to look up Peruvian taxpayers, people and companies, by RUC, their
11-digit tax identification number. It has an HTTP API, a web platform for your team, SDKs for
three languages and an MCP server for AI assistants.

SUNAT, the Peruvian tax authority, offers individual lookups only through a web page
protected by Cloudflare, which is unreliable to automate. It also publishes the full
registry as a daily file. This service downloads that file on a schedule, loads it into
SQLite and answers lookups from your own server.

- **Independent lookups.** Once the registry is loaded, lookups do not depend on SUNAT.
- **Safe updates.** Each sync loads the new registry separately. The current data keeps
  answering lookups until the new data is complete, and stays in use if the sync fails.
- **Access control.** API keys with `read` or `write` scope, which you can revoke at any
  time, with an optional expiry date and limit of requests per minute.
- **Usage per key.** Requests, errors, RUCs looked up and latency of each key, for up to 12 months.
- **Web platform.** Your team signs in to look up one or many taxpayers, manage its API keys and
  follow the syncs, in English or Spanish. It is [optional](#web-platform).
- **Ready to integrate.** SDKs for TypeScript, Python and Go, and an optional MCP server for
  AI assistants.

This is an independent project. It is not affiliated with or endorsed by SUNAT.

## Contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Configuration](#configuration)
- [API](#api)
- [Web platform](#web-platform)
- [SDKs](#sdks)
- [MCP server](#mcp-server)
- [Operation](#operation)
- [Performance](#performance)
- [Storage options](#storage-options)
- [Contributing](#contributing)
- [Security](#security)
- [License](#license)

## Requirements

- [Docker](https://docs.docker.com/get-docker/) with Docker Compose, on `amd64` or `arm64`.
- Outbound HTTPS access to `www2.sunat.gob.pe` and `ghcr.io`.
- Only for the [web platform](#web-platform): an account of [Resend](https://resend.com) or Google
  for the sign-in, and a domain with HTTPS if your team enters from other machines.
- The following resources:

| Resource | Measured | Recommended |
| --- | --- | --- |
| Memory | Up to 120 MiB for the API during a sync, 17 MiB for the MCP server and 135 MiB for the web platform | 1 GB |
| Disk | 2.1 GB for the registry, and about 4.7 GB while a sync replaces it | 10 GB free |

The memory figures of the API and the MCP server are the peaks of two full syncs of version 0.1.0
in Docker on December 29, 2026. The one of the web platform is its peak while one person used it, on
December 30, 2026. The size of the registry comes from the [benchmark](#performance), and a sync needs room
for the old registry, the new one and the downloaded file. The disk figures do not include the
Docker images or the temporary files that SQLite uses to build the indexes. The recommendations leave room for them and for growth.

## Installation

1. Download the Docker Compose file and the example configuration to a new directory:

   ```sh
   mkdir peru-ruc-lookup && cd peru-ruc-lookup
   curl -fsSLO https://raw.githubusercontent.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/main/docker-compose.yml
   curl -fsSL -o .env https://raw.githubusercontent.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/main/.env.example
   ```

2. Generate the owner key, and set it as `API_ADMIN_KEY` in `.env`:

   ```sh
   openssl rand -hex 32
   ```

3. Download the images and start the service:

   ```sh
   docker compose pull
   docker compose up -d --wait
   ```

   The first sync starts immediately and takes a few minutes. Until it finishes, lookups
   return HTTP 503. Run `docker compose logs -f` to follow it: it ends with the message `sync finished`.

4. Create the first API key. The owner key is only for managing keys, so give each
   application its own:

   ```sh
   export API_ADMIN_KEY="<the value from .env>"
   curl -X POST http://localhost:8080/v1/keys \
     -H "Authorization: Bearer $API_ADMIN_KEY" \
     -H "Content-Type: application/json" \
     -d '{"name":"billing","scope":"read"}'
   ```

   Save the `secret` of the response now. It cannot be retrieved again.

5. Look up a RUC. This one belongs to SUNAT:

   ```sh
   export API_KEY="<the secret>"
   curl -H "Authorization: Bearer $API_KEY" http://localhost:8080/v1/ruc/20131312955
   ```

To build the images yourself instead, clone the repository, create `.env` from `.env.example`
and run `make up`.

By default, the service only accepts connections from the same machine. To publish it, put
it behind a reverse proxy with HTTPS. See how to
[secure your deployment](SECURITY.md#secure-your-deployment).

## Configuration

Set these variables in `.env`, then run `docker compose up -d` to apply them. Only `API_ADMIN_KEY` is
required. The web platform has [its own variables](#variables-of-the-platform).

| Variable | Default | Description |
| --- | --- | --- |
| `API_ADMIN_KEY` | | Owner key: at least 32 printable ASCII characters without spaces |
| `SYNC_SCHEDULE` | `0 6 * * *` | When to sync, as a cron expression with five fields, until someone [changes it](#start-and-follow-a-sync) |
| `SYNC_TIMEZONE` | `America/Lima` | IANA time zone of `SYNC_SCHEDULE` |
| `SYNC_WORKERS` | `4` | Goroutines that parse the file, from 1 to 64 |
| `DATABASE_URL` | `file:/data/padron.db` | SQLite file. In Docker, keep it in `/data`, which is the persistent volume. |
| `IMAGE_VERSION` | `latest` | Version of the images, such as `0.2.0` |
| `BIND_ADDRESS` | `127.0.0.1` | Host interface on which the ports are published |
| `API_PORT` | `8080` | Host port of the API |
| `COMPOSE_PROFILES` | | Optional services, separated by commas: `mcp` for the [MCP server](#mcp-server) and `web` for the [web platform](#web-platform) |
| `MCP_PORT` | `3000` | Host port of the MCP server |
| `MCP_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Host names that the MCP server accepts, separated by commas |

SUNAT usually publishes the file early in the morning, Lima time. A sync that finds no new
file ends without loading anything.

## API

Send the key in every request as `Authorization: Bearer <key>`.

| Endpoint | Scope | Description |
| --- | --- | --- |
| `GET /healthz` | Public | Check that the API is running |
| `GET /v1/ruc/{ruc}` | `read` | Look up a taxpayer |
| `POST /v1/ruc/batch` | `read` | Look up to 100 taxpayers in one request |
| `GET /v1/ruc` | `read` | List the registry in pages, or search it by name |
| `GET /v1/syncs` | `read` | List sync history, newest first |
| `GET /v1/syncs/schedule` | `read` | Get the active expression, time zone and next run |
| `PUT /v1/syncs/schedule` | `write` | Save and apply a new schedule |
| `POST /v1/syncs` | `write` | Start a sync in the background |
| `GET /v1/syncs/latest` | `read` | Get the state of the running or most recent sync |
| `GET /v1/syncs/latest/events` | `read` | Follow the running sync in real time |
| `POST /v1/keys` | Owner key | Create a key, with an optional [owner](#see-the-usage-of-each-key), [limit and expiry](#limit-a-key) |
| `GET /v1/keys` | Owner key | List the keys that are not revoked, without their secrets |
| `DELETE /v1/keys/{id}` | Owner key | Revoke a key, effective on the next request |
| `GET /v1/usage` | Owner key | List the keys with their usage |
| `GET /v1/usage/{id}` | Owner key | Get the usage of a key over time |
| `GET /v1/mcp-clients` | Owner key | List the [MCP clients](#mcp-server) that used each key |

The `write` scope includes `read`, and the owner key can use every endpoint. The
[OpenAPI document](openapi.yaml) describes every request, response and error.

### Look up a taxpayer

`GET /v1/ruc/{ruc}` needs the 11 digits, including any leading zeros. This response shows
an invented taxpayer:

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

- Values are text, exactly as SUNAT publishes them. A value missing from the registry is
  `null`. Most taxpayers have no address.
- `status` is the taxpayer status and `condition` is the condition of the tax address.
  SUNAT cuts both to 20 characters, and may add new values.
- `ubigeo` is the code of the district: two digits for the region, two for the province and
  two for the district.

### Look up several taxpayers

`POST /v1/ruc/batch` receives from 1 to 100 RUCs, and answers with one result for each, in the
same order. An invalid or missing RUC does not affect the others:

```sh
curl -H "Authorization: Bearer $API_KEY" -d '{"rucs": ["00123456789", "99999999999", "123"]}' \
  http://localhost:8080/v1/ruc/batch
```

```json
{
  "results": [
    {"ruc": "00123456789", "status": "found", "taxpayer": {"ruc": "00123456789", "...": "..."}},
    {"ruc": "99999999999", "status": "not_found", "taxpayer": null},
    {"ruc": "123", "status": "invalid", "taxpayer": null}
  ]
}
```

### List and search the registry

`GET /v1/ruc` returns taxpayers in ascending RUC order, with the number of items in the page
and in the whole registry, or of all the matches of a search:

```json
{"items": [{"ruc": "00123456789", "name": "CAFÉ PEÑA & LUNA", "...": "..."}], "count": 1, "total": 1}
```

| Parameter | Default | Description |
| --- | --- | --- |
| `limit` | `50` | Items per page, from 1 to 100 |
| `offset` | `0` | Taxpayers to skip |
| `after` | None | Return only the RUCs greater than this one. It cannot be combined with `offset`. |
| `search` | None | Return only the taxpayers whose name has all these words, up to 10 |

Use `offset` to jump to a page. To read the whole registry, send in `after` the last RUC of
the previous page until a page is empty: a deep `offset` is much slower.

A search such as `?search=garcia+lopez` finds the words in any order, and ignores case, accents
and punctuation:

- A word of three or more characters also matches the start of a longer one: `lop` finds
  `LOPEZ`. A shorter one matches only the whole word.
- Initials count as one word, so `SAC` and `S.A.C.` give the same results.

### Limit a key

By default a key has no limit and does not expire. To change that, add these fields when you
create it with `POST /v1/keys`:

```json
{
  "name": "billing",
  "scope": "read",
  "requests_per_minute": 60,
  "expires_at": "2027-12-31T23:59:59-05:00"
}
```

- Over its limit, a key gets HTTP 429, and `Retry-After` says how many seconds to wait. The SDKs
  wait and try again, unless the wait is longer than their timeout.
- A key can use its whole limit at once, and then recovers it little by little: with 60 requests
  per minute, one each second. A key that rests can therefore exceed the limit in its first
  minute, up to twice.
- The limit applies to lookups, lists, searches and sync starts. A lookup of several RUCs is one
  request.
- The limits are counted in memory, so they start again when the API restarts.
- An expired key gets HTTP 401 from that moment, and stays in the list until you revoke it.
- The owner key has no limit and does not expire.

### See the usage of each key

`GET /v1/usage` returns the active and revoked keys, in pages, with their usage between two days:

```sh
curl -H "Authorization: Bearer $API_ADMIN_KEY" \
  "http://localhost:8080/v1/usage?from=2026-12-01&to=2026-12-31&timezone=America/Lima"
```

```json
{
  "items": [
    {
      "key": {
        "id": "0123456789abcdef0123456789abcdef",
        "name": "billing",
        "scope": "read",
        "owner": "ana",
        "created_at": "2026-12-01T15:04:05Z",
        "last_used_at": "2026-12-29T18:30:00Z",
        "revoked_at": null
      },
      "requests": 1200,
      "errors": 3,
      "rucs": 4100,
      "average_latency_ms": 0.8
    }
  ],
  "count": 1,
  "total": 1
}
```

- Both days are included, and the range has up to 12 months. By default it is the last 30 days
  in UTC.
- `GET /v1/usage/{id}` adds the usage by operation and a point for each day. With
  `interval=hour`, there is a point for each hour in ranges of up to 31 days.
- **The owner is optional.** Send `owner` when you create a key to say who uses it, and
  `?owner=ana` returns only the keys of that person. Leave it out for a key that several people
  share: its usage is counted together.
- Lookups, lists, searches and sync starts are counted. The owner key and the state of the
  syncs are not. A 404 is not an error, because it is a valid answer.
- The usage never contains RUCs, searched names or secrets, and is deleted after 12 months.
- It is saved every 10 seconds and when the API stops. If the API is killed, up to the last 10
  seconds are lost.

### Handle errors

Errors have a stable `code` for programs and a `message` for people, which may change:

```json
{"code":"ruc_not_found","message":"RUC not found."}
```

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `invalid_ruc` | The RUC does not have exactly 11 digits |
| 400 | `invalid_query` | `limit`, `offset` or `search` is not valid, or `offset` was sent with `after`. In the usage, a date, the range, the time zone or another parameter is not valid. |
| 401 | `unauthorized` | The key is missing, unknown, revoked or expired |
| 403 | `forbidden` | The key does not have the required scope |
| 404 | `ruc_not_found` | The RUC is not in the registry |
| 404 | `key_not_found` | The key of the usage does not exist, or was revoked more than 12 months ago |
| 409 | `sync_running` | A sync is already running |
| 429 | `rate_limited` | The key has reached its limit. `Retry-After` says how long to wait. |
| 503 | `no_data` | The registry has not been loaded yet. `Retry-After` says how long to wait. |
| 503 | `search_unavailable` | Version 0.1.0 loaded the registry, without an index of names. The sync that starts with the new version adds it; the other lookups work meanwhile. |

### Start and follow a sync

The API uses `SYNC_SCHEDULE` and `SYNC_TIMEZONE` until someone with the `write` scope saves a schedule.
Send `{"expression":"0 6 * * *","timezone":"America/Lima"}` to `PUT /v1/syncs/schedule`.
The response includes `next_run`. An invalid schedule returns 400 and leaves the previous one active.
Changing the schedule keeps any running sync going. Back up `<database>.sync.db` with the other
data files. It holds the saved schedule and a record of each run since this upgrade, including failed
and unchanged runs, but never a copy of the registry. A restart marks interrupted runs as failed.

`GET /v1/syncs?from=2026-12-01&to=2026-12-31&limit=20&offset=0` filters by start day in Lima,
including both dates. The response has `items` and `total`. Each item records the trigger in
`actor`, including the name and ID of an issued key even after revocation. Only the owner key
can send an optional `{"member":"opaque-id"}` when starting a sync.

To start a sync at any other time, use a key with `write` scope:

```sh
curl -X POST -H "Authorization: Bearer $API_KEY" http://localhost:8080/v1/syncs
```

The API answers 202 and runs the sync in the background. `GET /v1/syncs/latest` returns
its state:

```json
{
  "status": "running",
  "started_at": "2026-12-28T11:00:00Z",
  "finished_at": null,
  "rows_loaded": 0,
  "rows_rejected": 0,
  "error": null,
  "progress": {
    "stage": "loading",
    "percent": 41.7,
    "bytes_received": 397312345,
    "bytes_total": 397312345,
    "rows_loaded": 7760000,
    "rows_rejected": 1
  }
}
```

- `status` is `running`, `succeeded`, `unchanged` (SUNAT has not published a new file) or
  `failed`.
- `stage` is `downloading`, `verifying`, `loading` or `indexing`.
- `percent` refers to the current stage. It is `null` while indexing, which cannot be
  measured.

`GET /v1/syncs/latest/events` sends the same object about once per second, as
[Server-Sent Events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events),
until the sync ends:

```sh
curl -N -H "Authorization: Bearer $API_KEY" http://localhost:8080/v1/syncs/latest/events
```

To show the progress on a web page, **do not send the API key to the browser**: anyone who
opens the page could copy it. Let your own server add the key and forward the stream, and
protect that route like the rest of your site. For example, with Bun:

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

## Web platform

An optional website where a team uses the service without writing code:

| Page | What it does | Who can use it |
| --- | --- | --- |
| Taxpayers | Look up a RUC, search by name and browse the registry | Everyone |
| Bulk lookup | Look up to 10,000 RUCs, pasted or from a CSV file, and export the results | Everyone |
| API keys | Create and revoke keys, and see their usage and MCP clients | Everyone, for their own keys. Administrators see all of them. |
| Registry | Follow the syncs and see their history | Everyone. The `write` and `admin` roles also start syncs and change the schedule. |
| Team | Invite people and assign their roles | Administrators |

The interface is in English and Spanish, and shows every date in Lima time.

The platform needs version 0.2.0 or later of the images. If you installed an older one,
[update it](CHANGELOG.md#update-from-010) first: the API keys are kept.

### Deploy the platform

It runs next to the API, in its own container. Start from a working [installation](#installation).

1. Choose how your team signs in. You can enable both:

   - **A code sent by email.** In [Resend](https://resend.com), verify your domain and create an API
     key that can only send emails. Set `WEB_RESEND_API_KEY` and `WEB_EMAIL_FROM`.
   - **Google.** In the [Google Cloud console](https://console.cloud.google.com/apis/credentials),
     create an OAuth client of type "Web application" with the redirect URI
     `<WEB_URL>/api/auth/callback/google`. Set `WEB_GOOGLE_CLIENT_ID` and
     `WEB_GOOGLE_CLIENT_SECRET`.

2. Add the configuration to `.env`. This example uses Resend:

   ```ini
   COMPOSE_PROFILES=web
   WEB_URL=https://ruc.example.com
   WEB_AUTH_SECRET=<the result of: openssl rand -hex 32>
   WEB_ADMIN_EMAILS=you@example.com
   WEB_RESEND_API_KEY=<your key of Resend>
   WEB_EMAIL_FROM=RUC Lookup <ruc@example.com>
   ```

   To try it on your own machine, use `WEB_URL=http://localhost:3001` and skip step 4.

3. Start it. If something is missing, it stops, and `docker compose logs web` names the variable:

   ```sh
   docker compose pull
   docker compose up -d --wait
   ```

4. Publish it with HTTPS through a reverse proxy, which must replace the `X-Forwarded-For` header
   with the address of the client. [Caddy](https://caddyserver.com) does it and gets the
   certificate by itself:

   ```text
   ruc.example.com {
     reverse_proxy 127.0.0.1:3001
   }
   ```

   With nginx, inside a `server` block that already has a certificate:

   ```nginx
   location / {
     proxy_pass http://127.0.0.1:3001;
     proxy_http_version 1.1;
     proxy_set_header Host $host;
     proxy_set_header X-Forwarded-For $remote_addr;
     proxy_set_header X-Forwarded-Proto $scheme;
   }
   ```

5. Open the address and sign in with one of `WEB_ADMIN_EMAILS`: that is the first administrator.
   Invite the rest of the team from the "Team" page. Nobody can enter without an invitation.

To run it from the source code instead, see the [guide of the platform](apps/web/README.md).

### Variables of the platform

| Variable | Default | Description |
| --- | --- | --- |
| `WEB_URL` | | Required. Public address, without a path. It must use HTTPS, except on `localhost`. |
| `WEB_AUTH_SECRET` | | Required. Signs the sessions: at least 32 characters |
| `WEB_ADMIN_EMAILS` | | Required. Addresses that enter as administrators without an invitation, separated by commas |
| `API_ADMIN_KEY` | | Required. The owner key of the API. It never reaches the browser. |
| `WEB_PORT` | `3001` | Host port of the platform |
| `WEB_RESEND_API_KEY` | | Key of Resend, to sign in with a code sent by email |
| `WEB_EMAIL_FROM` | | Sender of the emails, of a domain verified in Resend. Required with `WEB_RESEND_API_KEY`. |
| `WEB_RESEND_TEMPLATE_ID` | | Optional template of Resend, instead of the one of the platform |
| `WEB_GOOGLE_CLIENT_ID`, `WEB_GOOGLE_CLIENT_SECRET` | | OAuth client, to sign in with Google. Its redirect URI is `<WEB_URL>/api/auth/callback/google`. |

Set the variables of Resend, those of Google or both: the platform does not start without a way to
sign in. The [guide of the platform](apps/web/README.md#sign-in) explains the sign-in in detail.

## SDKs

The three SDKs offer the same operations: look up and search taxpayers, start, follow and schedule
syncs, and manage keys. They validate the RUC before sending it, use typed errors, and retry temporary
failures of requests that are safe to repeat.

The examples read the key from `API_KEY` and use the default address,
`http://127.0.0.1:8080`.

### TypeScript

Runs on Node.js 22 or later, Bun and Deno. See the
[TypeScript SDK guide](sdks/typescript/README.md).

```sh
npm install peru-ruc-lookup
```

```ts
import { Client, NotFoundError } from "peru-ruc-lookup";

const client = new Client(process.env.API_KEY ?? "", {
  baseUrl: "http://127.0.0.1:8080",
});

try {
  const taxpayer = await client.lookup("20131312955");
  console.log(taxpayer.name, taxpayer.status);
} catch (error) {
  if (!(error instanceof NotFoundError)) throw error;
  console.log("The RUC is not in the registry.");
}
```

### Python

Requires Python 3.10 or later. See the [Python SDK guide](sdks/python/README.md).

```sh
pip install peru-ruc-lookup
```

```python
import os

from peru_ruc_lookup import Client, NotFoundError

with Client(os.environ["API_KEY"], base_url="http://127.0.0.1:8080") as client:
    try:
        taxpayer = client.lookup("20131312955")
        print(taxpayer.name, taxpayer.status)
    except NotFoundError:
        print("The RUC is not in the registry.")
```

`AsyncClient` offers the same operations for `asyncio`.

### Go

Requires Go 1.25 or later. See the [Go SDK guide](sdks/go/README.md).

```sh
go get github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/sdks/go
```

```go
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"

	peruruc "github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/sdks/go"
)

func main() {
	client := peruruc.NewClient(os.Getenv("API_KEY"),
		peruruc.WithBaseURL("http://127.0.0.1:8080"))

	taxpayer, err := client.Lookup(context.Background(), "20131312955")
	if errors.Is(err, peruruc.ErrNotFound) {
		fmt.Println("The RUC is not in the registry.")
		return
	}
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(taxpayer.Name, taxpayer.Status)
}
```

## MCP server

The optional [MCP](https://modelcontextprotocol.io) server gives AI assistants these tools:

| Tool | Description |
| --- | --- |
| `lookup_ruc` | Look up a taxpayer by RUC |
| `lookup_rucs` | Look up to 100 RUCs in one call |
| `search_taxpayers` | Search taxpayers by name, in pages |

To deploy it next to the API, set `COMPOSE_PROFILES=mcp` in `.env` and run
`docker compose up -d`. It listens on `http://localhost:3000/mcp`.

Give each assistant its own key with `read` scope. The server forwards the key to the API
and does not store it. For example, with Claude Code:

```sh
claude mcp add --transport http ruc-lookup http://localhost:3000/mcp \
  --header "Authorization: Bearer $API_KEY"
```

If you publish the server under another host name, add that name to `MCP_ALLOWED_HOSTS`.

`GET /v1/mcp-clients` lists the clients that used each key, with the name and version that they
declare and the date of last use. A client can declare any name, so it proves nothing about who
used the key: to tell people apart, give each one a different key. The server cannot tell which
clients are connected now. Each key remembers its last 20 clients, for up to 12 months.

To remove the server, run `docker compose down`, remove `mcp` from `COMPOSE_PROFILES` and run
`docker compose up -d`. The data and the API keys are kept.

## Operation

| Task | Command |
| --- | --- |
| Show the state of the services | `docker compose ps` |
| Follow the logs | `docker compose logs -f` |
| Stop the services and keep the data | `docker compose down` |
| Update to the latest version | `docker compose pull`, then `docker compose up -d` |

**Choose a version.** The [changelog](CHANGELOG.md) lists the changes of each version, and how to
[update from 0.1.0](CHANGELOG.md#update-from-010). To control when you update, set `IMAGE_VERSION` to one of
them instead of `latest`.

**Back up the API keys.** The registry can always be downloaded again, but the issued keys
cannot be recovered. They are stored apart from the registry, as SHA-256 digests, with their usage:

```sh
docker compose cp api:/data/padron.db.keys.db ./keys-backup.db
```

The schedule and the history of the syncs are in `/data/padron.db.sync.db`.

**Back up the accounts of the web platform.** They have their own volume. Stop the platform and copy
the whole directory, because the latest changes can be in the files next to the database:

```sh
docker compose stop web
docker compose cp web:/data ./accounts-backup
docker compose start web
```

To restore them, replace the files and give them to the user of the container:

```sh
docker compose stop web
docker run --rm --volumes-from "$(docker compose ps -aq web)" -v "$PWD/accounts-backup:/backup:ro" \
  alpine sh -c 'rm -f /data/* && cp /backup/* /data/ && chown 65532:65532 /data/*'
docker compose start web
```

**Rotate the owner key.** Change `API_ADMIN_KEY` in `.env` and run
`docker compose up -d`. The issued keys remain valid.

## Performance

A full sync took about two minutes, including the download, on an Apple M2 with 8 cores and
16 GiB of memory, running the API code directly on macOS. It loaded 18,611,597 rows on
December 29, 2026. Times are in seconds:

| Workers | Download | Verify | Load | Index | Total |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 26.8 | 5.6 | 46.9 | 44.0 | 123.3 |
| 2 | 26.8 | 5.6 | 46.7 | 44.1 | 123.2 |
| 4 | 26.8 | 5.6 | 45.9 | 43.2 | 121.5 |

The file was downloaded once, and that time depends mainly on SUNAT and the network. More
workers help little, because SQLite allows only one writer at a time.

Most of the time to index goes to the names. On the same data and hardware, a search for
`garcia lopez maria` took 0.3 seconds and one for `mar`, with almost 2 million matches, 1.2
seconds.

The full results are in [`benchmarks/`](benchmarks): the
[run above](benchmarks/20261229-230731.txt) and
[one of version 0.1.0](benchmarks/20261229-010550.txt), which did not index the names. To measure your own
hardware, see [Benchmarks](CONTRIBUTING.md#benchmarks).

## Storage options

| | Local SQLite | Turso Cloud |
| --- | --- | --- |
| Status | Supported | Not supported. Evaluated and [postponed](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/issues/11). |
| Where the data is | One file on your server | Managed cloud database, plus a local copy to calculate the daily changes |
| Cost | No database fees, only the disk of your server | Billed by plan and rows written |

On December 29, 2026, the [Turso plans](https://turso.tech/pricing) included 10 million
written rows per month in the Free plan and 25 million in the Developer plan. The first
load alone inserts 18.6 million rows: it does not fit in the Free plan, and would use about
74% of the Developer plan. We did not measure the rows that Turso actually bills. In
addition, its Go driver did not recover reliably from interrupted uploads in our tests.

## Contributing

Contributions are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains the setup, the
commands and the pull request process. Everyone who takes part must follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Do not report vulnerabilities in public issues. [SECURITY.md](SECURITY.md) explains how to
report them privately.

## License

[MIT](LICENSE)
