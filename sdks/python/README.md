# Peruvian RUC Lookup: Python SDK

Typed client for [Peruvian RUC Lookup](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup),
a self-hosted service that looks up Peruvian taxpayers by RUC, their 11-digit tax
identification number, in the registry published by SUNAT.

- Look up taxpayers, start and follow registry syncs, manage API keys, and see their usage.
- Synchronous and `asyncio` clients with the same operations.
- Validated responses, typed errors, and automatic retries when they are safe.
- Fully typed, for Python 3.10 or later.

The SDK connects to your own deployment. To create one, follow the
[installation guide](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup#installation).

## Installation

```sh
pip install peru-ruc-lookup
```

With uv, use `uv add peru-ruc-lookup`. The package is imported as `peru_ruc_lookup`.

## Quick start

```python
import os

from peru_ruc_lookup import Client, NotFoundError

with Client(os.environ["API_KEY"], base_url="http://127.0.0.1:8080") as client:
    try:
        taxpayer = client.lookup("20131312955")
        print(taxpayer.name, taxpayer.status, taxpayer.condition)
    except NotFoundError:
        print("The RUC is not in the registry.")
```

`AsyncClient` offers the same operations for `asyncio`:

```python
import asyncio
import os

from peru_ruc_lookup import AsyncClient


async def main() -> None:
    async with AsyncClient(os.environ["API_KEY"]) as client:
        taxpayer = await client.lookup("20131312955")
        print(taxpayer.name)


asyncio.run(main())
```

Without `with`, call `close()` on `Client`, or `aclose()` on `AsyncClient`, when you finish.

## Operations

| Method | Scope | Result |
| --- | --- | --- |
| `lookup(ruc)` | `read` | The taxpayer |
| `lookup_many(rucs)` | `read` | One result for each of up to 100 RUCs, in the same order |
| `list_taxpayers(limit, offset, after, search)` | `read` | A page of the registry, or of a search by name, with its `items`, `count` and `total`. Pass the arguments by name. |
| `latest_sync()` | `read` | The state of the running or most recent sync |
| `watch_sync()` | `read` | A generator with the state of the running sync, until it ends |
| `start_sync()` | `write` | The state of the sync that was started in the background |
| `create_key(name, scope, owner, requests_per_minute, expires_at)` | Owner key | The new key, with its `secret` |
| `list_keys()` | Owner key | The keys that are not revoked, without their secrets |
| `revoke_key(key_id)` | Owner key | Nothing. It does not fail if the key no longer exists. |
| `list_usage(from_, to, timezone, owner, limit, offset)` | Owner key | A page of the active and revoked keys with their usage. Pass the arguments by name. |
| `key_usage(key_id, from_, to, timezone, interval)` | Owner key | The usage of a key by operation and by day or hour |
| `list_mcp_clients(owner, limit, offset)` | Owner key | A page of the MCP clients that used each key, with the name and version that they declare. Pass the arguments by name. |

The `write` scope includes `read`. The owner key is the `API_ADMIN_KEY` of the deployment,
and can use every operation.

### Taxpayer

Every value is text, exactly as SUNAT publishes it. `ruc`, `name` and `status` always have a
value. The other fields are `None` when the registry has none: `condition`, `ubigeo`,
`street_type`, `street_name`, `zone_code`, `zone_type`, `number`, `interior`, `lot`,
`apartment`, `block` and `kilometer`.

Results are [Pydantic](https://docs.pydantic.dev) models: `taxpayer.model_dump()` returns a
dictionary. Pass the RUC as a string to keep its leading zeros.

### Look up several taxpayers

`lookup_many` receives from 1 to 100 RUCs. An invalid or missing RUC does not affect the others:

```python
for result in client.lookup_many(["20131312955", "99999999999", "123"]):
    if result.taxpayer:
        print(result.ruc, result.taxpayer.name)
    else:
        print(result.ruc, result.status)  # "not_found" or "invalid"
```

### List and search the registry

`list_taxpayers` returns taxpayers in ascending RUC order, 50 per page by default and up to 100.
Use `offset` to jump to a page. To read the whole registry, pass in `after` the last RUC of the
previous page, because a deep offset is slow:

```python
page = client.list_taxpayers(limit=100)
while page.items:
    for taxpayer in page.items:
        print(taxpayer.ruc, taxpayer.name)
    page = client.list_taxpayers(limit=100, after=page.items[-1].ruc)
```

To find taxpayers by name, pass in `search` up to 10 words, in any order:

```python
page = client.list_taxpayers(search="garcia lopez", limit=20)
print(page.total, page.items)
```

The search ignores case, accents and punctuation. A word of three or more characters also
matches the start of a longer one, and `SAC` is the same as `S.A.C.`.

### Schedule and history

- `list_syncs(from_=start, to=end, limit=20, offset=0)` returns runs with their actors, newest first, and the total. The optional filters
  (from_, to, limit, offset) include both start dates in Lima. Use `date` values.
- `get_sync_schedule()` returns the expression, time zone and next run.
- `update_sync_schedule(expression, timezone)` saves a five-field cron expression and IANA zone, with the `write` scope.
- `start_sync_as(member)` attributes a run to a member ID with the owner key. Starts are never retried.

### Follow a sync

```python
client.start_sync()

for sync in client.watch_sync():
    if sync.progress:
        print(sync.progress.stage, sync.progress.percent)
    else:
        print(sync.status)
```

`watch_sync` reconnects if the connection is cut, and gives up after five failures in a row. If
no sync is running, it yields only the most recent one. With `AsyncClient`, use `async for`.

### Manage keys

```python
with Client(os.environ["API_ADMIN_KEY"]) as admin:
    key = admin.create_key("billing", "read")
    print(key.id, key.secret)  # The secret cannot be retrieved again.

    admin.revoke_key(key.id)
```

A key can have a limit of requests per minute and an expiry date. By default it has neither:

```python
from datetime import datetime, timezone

admin.create_key(
    "partner",
    "read",
    requests_per_minute=60,
    expires_at=datetime(2027, 12, 31, tzinfo=timezone.utc),
)
```

### See the usage of the keys

The `owner` is optional: it says who uses the key, to filter the usage. Leave it out for a key
that several people share.

```python
from datetime import date

with Client(os.environ["API_ADMIN_KEY"]) as admin:
    key = admin.create_key("billing", "read", owner="ana")

    first, last = date(2026, 12, 1), date(2026, 12, 31)
    page = admin.list_usage(from_=first, to=last, timezone="America/Lima", owner="ana")
    for item in page.items:
        print(item.key.name, item.requests, item.errors)

    usage = admin.key_usage(key.id, from_=first, to=last, timezone="America/Lima")
    for point in usage.points:
        print(point.start, point.requests)
```

Both days are included, and the range has up to 12 months. By default it is the last 30 days
in UTC. `interval="hour"` returns a point for each hour, in up to 31 days.

## Errors

| Error | Cause |
| --- | --- |
| `InvalidRUCError` | The RUC does not have exactly 11 digits. It is checked before sending the request. |
| `NotFoundError` | The RUC or the key does not exist, or no sync has run yet |
| `UnauthorizedError` | The key is missing, unknown, revoked or expired |
| `ForbiddenError` | The key does not have the required scope |
| `APIError` | Any other unexpected response |
| `NetworkError` | The service could not be reached or did not answer in time. See `__cause__`. |

`NotFoundError`, `UnauthorizedError` and `ForbiddenError` extend `APIError`, which has the HTTP
`status`, and the `code` and `message` of the service. Use `code` to tell errors apart, because
messages may change:

```python
from peru_ruc_lookup import APIError

try:
    client.start_sync()
except APIError as error:
    if error.code != "sync_running":
        raise
    print("A sync is already running.")
```

## Configuration

| Argument | Default | Description |
| --- | --- | --- |
| `base_url` | `http://127.0.0.1:8080` | Address of the deployment |
| `timeout` | `10` | Timeout of each attempt, in seconds. In `watch_sync`, of the wait for each state. |
| `http_client` | A new client | Your own `httpx.Client` or `httpx.AsyncClient`, for example to use a proxy. The SDK does not close it. |

Requests that fail because of the network, or with HTTP 429 or 5xx, are tried up to three times.
The SDK waits longer after each attempt and respects `Retry-After`. If that wait is longer than the timeout, it fails
without waiting: a key over its limit gets an API error with status 429 and code `rate_limited`. `start_sync` and
`create_key` are never repeated.

The SDK does not log. It does not read environment variables, including those that configure
proxies: to use a proxy, pass your own `http_client`.

## Links

- [Service documentation](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup#readme)
- [Report a problem](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/issues)
- [Report a vulnerability](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/blob/main/SECURITY.md)

This project is not affiliated with or endorsed by SUNAT.

## License

[MIT](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/blob/main/LICENSE)
