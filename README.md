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
  "error": null
}
```

The status is `running`, `succeeded`, `unchanged` (SUNAT has not published a new
file) or `failed`. A failed sync keeps the previous data.
