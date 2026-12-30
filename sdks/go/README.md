# Peruvian RUC Lookup: Go SDK

Client for [Peruvian RUC Lookup](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup),
a self-hosted service that looks up Peruvian taxpayers by RUC, their 11-digit tax
identification number, in the registry published by SUNAT.

- Look up taxpayers, start and follow registry syncs, manage API keys, and see their usage.
- Validated responses, errors for `errors.Is` and `errors.As`, and automatic retries when they
  are safe.
- No dependencies outside the standard library. Safe for concurrent use.
- Requires Go 1.25 or later.

The SDK connects to your own deployment. To create one, follow the
[installation guide](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup#installation).

## Installation

```sh
go get github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/sdks/go
```

## Quick start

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
	if taxpayer.Condition != nil {
		fmt.Println(*taxpayer.Condition)
	}
}
```

Create one client and share it. The [package reference](https://pkg.go.dev/github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/sdks/go)
documents every type and method.

## Operations

Every method takes a `context.Context` first.

| Method | Scope | Result |
| --- | --- | --- |
| `Lookup(ctx, ruc)` | `Read` | The taxpayer |
| `LookupMany(ctx, rucs)` | `Read` | One result for each of up to 100 RUCs, in the same order |
| `ListTaxpayers(ctx, opts)` | `Read` | A page of the registry, or of a search by name, with its `Items`, `Count` and `Total` |
| `LatestSync(ctx)` | `Read` | The state of the running or most recent sync |
| `WatchSync(ctx)` | `Read` | An iterator with the state of the running sync, until it ends |
| `StartSync(ctx)` | `Write` | The state of the sync that was started in the background |
| `CreateKey(ctx, name, scope, opts...)` | Owner key | The new key, with its `Secret` |
| `ListKeys(ctx)` | Owner key | The keys that are not revoked, without their secrets |
| `RevokeKey(ctx, id)` | Owner key | Only an error. It does not fail if the key no longer exists. |
| `ListUsage(ctx, opts)` | Owner key | A page of the active and revoked keys with their usage |
| `KeyUsage(ctx, id, opts)` | Owner key | The usage of a key by operation and by day or hour |
| `ListMCPClients(ctx, opts)` | Owner key | A page of the MCP clients that used each key, with the name and version that they declare |

The `Write` scope includes `Read`. The owner key is the `API_ADMIN_KEY` of the deployment, and
can use every operation.

### Taxpayer

Every value is text, exactly as SUNAT publishes it. `RUC`, `Name` and `Status` always have a
value. The other fields are pointers, and are `nil` when the registry has no value:
`Condition`, `Ubigeo`, `StreetType`, `StreetName`, `ZoneCode`, `ZoneType`, `Number`,
`Interior`, `Lot`, `Apartment`, `Block` and `Kilometer`.

### Look up several taxpayers

`LookupMany` receives from 1 to 100 RUCs. An invalid or missing RUC does not affect the others:

```go
results, err := client.LookupMany(ctx, []string{"20131312955", "99999999999", "123"})
if err != nil {
	return err
}
for _, result := range results {
	if result.Taxpayer != nil {
		fmt.Println(result.RUC, result.Taxpayer.Name)
	} else {
		fmt.Println(result.RUC, result.Status) // LookupNotFound or LookupInvalid
	}
}
```

### List and search the registry

`ListTaxpayers` returns taxpayers in ascending RUC order, 50 per page by default and up to 100.
Use `Offset` to jump to a page. To read the whole registry, pass in `After` the last RUC of the
previous page, because a deep offset is slow:

```go
opts := peruruc.ListOptions{Limit: 100}
for {
	page, err := client.ListTaxpayers(ctx, opts)
	if err != nil {
		return err
	}
	if page.Count == 0 {
		return nil
	}
	for _, taxpayer := range page.Items {
		fmt.Println(taxpayer.RUC, taxpayer.Name)
	}
	opts.After = page.Items[page.Count-1].RUC
}
```

To find taxpayers by name, pass in `Search` up to 10 words, in any order:

```go
page, err := client.ListTaxpayers(ctx, peruruc.ListOptions{Search: "garcia lopez", Limit: 20})
```

The search ignores case, accents and punctuation. A word of three or more characters also
matches the start of a longer one, and `SAC` is the same as `S.A.C.`.

### Schedule and history

- `ListSyncs(ctx, options)` returns runs with their actors, newest first, and the total. The optional filters
  (From, To, Limit, Offset) include both start dates in Lima. Use `YYYY-MM-DD` strings.
- `GetSyncSchedule(ctx)` returns the expression, time zone and next run.
- `UpdateSyncSchedule(ctx, expression, timezone)` saves a five-field cron expression and IANA zone, with the `write` scope.
- `StartSyncAs(ctx, member)` attributes a run to a member ID with the owner key. Starts are never retried.

### Follow a sync

```go
if _, err := client.StartSync(ctx); err != nil {
	return err
}
for sync, err := range client.WatchSync(ctx) {
	if err != nil {
		return err
	}
	fmt.Println(sync.Status)
	if sync.Progress != nil {
		fmt.Println(sync.Progress.Stage, sync.Progress.RowsLoaded)
	}
}
```

`WatchSync` reconnects if the connection is cut, and gives up after five failures in a row. If
no sync is running, it yields only the most recent one.

### Manage keys

```go
admin := peruruc.NewClient(os.Getenv("API_ADMIN_KEY"))

key, err := admin.CreateKey(ctx, "billing", peruruc.Read)
if err != nil {
	return err
}
fmt.Println(key.ID, key.Secret) // The secret cannot be retrieved again.

return admin.RevokeKey(ctx, key.ID)
```

A key can have a limit of requests per minute and an expiry date. By default it has neither:

```go
key, err = admin.CreateKey(ctx, "partner", peruruc.Read,
	peruruc.WithRequestsPerMinute(60),
	peruruc.WithExpiry(time.Now().AddDate(1, 0, 0)))
```

### See the usage of the keys

The owner is optional: it says who uses the key, to filter the usage. Leave it out for a key
that several people share.

```go
key, err := admin.CreateKey(ctx, "billing", peruruc.Read, peruruc.WithOwner("ana"))
if err != nil {
	return err
}

days := peruruc.UsageRange{From: "2026-12-01", To: "2026-12-31", TimeZone: "America/Lima"}
page, err := admin.ListUsage(ctx, peruruc.UsageOptions{UsageRange: days, Owner: "ana"})
if err != nil {
	return err
}
for _, item := range page.Items {
	fmt.Println(item.Key.Name, item.Requests, item.Errors)
}

usage, err := admin.KeyUsage(ctx, key.ID, peruruc.KeyUsageOptions{UsageRange: days})
if err != nil {
	return err
}
for _, point := range usage.Points {
	fmt.Println(point.Start, point.Requests)
}
```

Both days are included, and the range has up to 12 months. By default it is the last 30 days
in UTC. `Interval: peruruc.Hourly` returns a point for each hour, in up to 31 days.

## Errors

| Error | Cause |
| --- | --- |
| `ErrInvalidRUC` | The RUC does not have exactly 11 digits. It is checked before sending the request. |
| `ErrNotFound` | The RUC or the key does not exist, or no sync has run yet |
| `ErrUnauthorized` | The key is missing, unknown, revoked or expired |
| `ErrForbidden` | The key does not have the required scope |
| `*APIError` | Any unexpected response, including those that match the errors above |
| `*NetworkError` | The service could not be reached or did not answer in time. It wraps the cause. |

Compare the first four with `errors.Is`. For the details of a response, use `errors.As` with
`*APIError`, which has the HTTP `Status`, and the `Code` and `Message` of the service. Use
`Code` to tell errors apart, because messages may change:

```go
_, err := client.StartSync(ctx)
var apiErr *peruruc.APIError
if errors.As(err, &apiErr) && apiErr.Code == "sync_running" {
	fmt.Println("A sync is already running.")
	return nil
}
return err
```

If the context ends, the methods return its error.

## Configuration

| Option | Default | Description |
| --- | --- | --- |
| `WithBaseURL` | `http://127.0.0.1:8080` | Address of the deployment |
| `WithTimeout` | 10 seconds | Limit of each attempt. In `WatchSync`, of the wait for each state. |
| `WithHTTPClient` | A new client | Your own `*http.Client`, for example to change the transport. Redirects are always disabled. |

Requests that fail because of the network, or with HTTP 429 or 5xx, are tried up to three times.
The SDK waits longer after each attempt and respects `Retry-After`. If that wait is longer than the timeout, it fails
without waiting: a key over its limit gets an API error with status 429 and code `rate_limited`. `StartSync` and
`CreateKey` are never repeated.

## Links

- [Service documentation](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup#readme)
- [Report a problem](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/issues)
- [Report a vulnerability](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/blob/main/SECURITY.md)

This project is not affiliated with or endorsed by SUNAT.

## License

[MIT](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/blob/main/LICENSE)
