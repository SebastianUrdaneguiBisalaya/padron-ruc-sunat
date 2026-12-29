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
