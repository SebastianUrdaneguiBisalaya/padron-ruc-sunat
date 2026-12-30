# AGENTS.md

Instructions for coding agents working in this repository.

## Project

`peru-ruc-lookup` is an open source, self-hosted microservice to look up Peruvian taxpayers by RUC.

SUNAT only offers lookups through a web page protected by Cloudflare, which is unreliable to automate. SUNAT also publishes the full registry as a daily file, the *padrón reducido*. This project downloads that file on a schedule, loads it into SQLite, and serves lookups through an HTTP API that any person or company can deploy with Docker.

Current state: version 0.2.0 of the API, the MCP server, the web platform and the three SDKs is published. The API syncs the registry, answers lookups and manages API keys; the MCP server offers tools to look up and search taxpayers; the three SDKs cover every operation of the API; and the web platform lets a team use all of it from the browser. The [releases](#releases) section has the names and destinations.

## Hard rules

- **GitHub work goes through the `github` skill** (`.claude/skills/github/SKILL.md`). Use it every time the user asks for an issue, a commit or a pull request. Do not improvise the format, and never merge.
- **Everything in the repository is written in English**: code, comments, documentation, commits. The conversation with the user may be in Spanish.
- **Pin exact versions** of third-party packages. Commit `bun.lock`, `uv.lock` and `go.sum`.
- **Never commit** secrets, databases or padrón files.
- **Do not add a dependency** the standard library covers reasonably well.
- **Never download or write UI components.** Only the maintainer adds them to `packages/ui`, with `make ui-add <names>`. Reuse the ones that are there and build the views by combining them. If one is missing, stop, say which one, and continue when the maintainer has added it.
- **Delete what a test leaves behind.** Downloaded padrón files, test databases, Docker volumes and images take gigabytes: delete the ones you created as soon as you finish using them, and never the ones of the maintainer.
- Run `make check` before saying that a change is finished.

## Structure

| Path | Content |
| --- | --- |
| `apps/api/cmd/api` | Go entry point: wiring only |
| `apps/api/cmd/bench` | Go entry point of `make bench` |
| `apps/api/internal` | Go packages: `config`, `download`, `padron` (parser), `storage`, `sync`, `keys`, `httpapi` and `benchmark` |
| `apps/mcp` | Optional MCP server (TypeScript, Bun) |
| `apps/web` | Web platform for the team of a deployment (Next.js, Tailwind CSS) |
| `apps/www` | Landing page (Next.js, Tailwind CSS), in English and Spanish |
| `packages/auth` | Sign-in of `apps/web`: accounts file, methods, emails, roles and access rules (Better Auth) |
| `packages/i18n` | Languages, types and formats that both websites share, and the texts of `apps/web` |
| `packages/ui` | shadcn/ui components, styles and themes that `apps/web` uses |
| `sdks/typescript`, `sdks/python`, `sdks/go` | Published SDKs, each with its own README |
| `openapi.yaml` | API contract |
| `Dockerfile`, `docker-compose.yml` | Images of the API, the MCP server and the web platform, and their deployment |
| `benchmarks` | Measured sync results (`.txt`), the source for the README tables |
| `.github/workflows` | Release workflows, for the Docker images and each SDK; there is no CI, so run `make check` locally |

- Go: the root `go.mod` is the backend. `sdks/go` is its own module, so SDK users do not inherit backend dependencies. `go.work` joins them for local development.
- TypeScript: Bun workspaces with one hoisted `node_modules` at the root. Versions live **only** in `workspaces.catalog` of the root `package.json`; every package refers to them as `"catalog:"`.
- Every `tsconfig*.json` extends the root `tsconfig.base.json` and only adds what is specific to its package.
- Python: uv workspace with one `.venv` and one `uv.lock` at the root.

Run `make` to list the commands.

## The padrón file

Source: `https://www2.sunat.gob.pe/padron_reducido_ruc.zip`, linked from <https://www.sunat.gob.pe/descargaPRR/mrc137_padron_reducido.html>.

Measured on the file of 2026-12-28:

- 397 MB zip with a single 1.59 GB `padron_reducido_ruc.txt`; 18,608,610 rows plus a header.
- Generated around 02:40 Lima time. The server sends `ETag` and `Last-Modified`: use them to skip unchanged files.
- Pipe-delimited with a trailing pipe (16 fields, the last one empty), LF line endings, no quoting: a `"` is a literal character.
- Single-byte encoding, **not UTF-8**. Bytes `0x91`-`0x97` are present, so decode as Windows-1252, not ISO-8859-1.
- About 300 rows mix in UTF-8 text: 102 as raw bytes (`0xC3 0x91` for `Ñ`), 5 of them encoded twice, and some 200 with `Ñ` written as `0xC3` plus the HTML entity `&#145;`. The parser repairs them, reading as UTF-8 only the sequences that start with `0xC2` or `0xC3`; others, such as `0xD1 0xB4` (`Ñ´`), are real Windows-1252 text.
- No duplicate RUCs. Rows are **not** sorted by RUC.

| # | Source column | Field | Rows with a value | Nullable |
| --- | --- | --- | ---: | --- |
| 1 | RUC | `ruc` | 100% | no |
| 2 | NOMBRE O RAZÓN SOCIAL | `name` | 100% (one row is `-`) | no |
| 3 | ESTADO DEL CONTRIBUYENTE | `status` | 100% | no |
| 4 | CONDICIÓN DE DOMICILIO | `condition` | 99.5% | yes |
| 5 | UBIGEO | `ubigeo` | 14.8% | yes |
| 6 | TIPO DE VÍA | `street_type` | 10.8% | yes |
| 7 | NOMBRE DE VÍA | `street_name` | 12.6% | yes |
| 8 | CÓDIGO DE ZONA | `zone_code` | 7.9% | yes |
| 9 | TIPO DE ZONA | `zone_type` | 9.3% | yes |
| 10 | NÚMERO | `number` | 9.5% | yes |
| 11 | INTERIOR | `interior` | 1.8% | yes |
| 12 | LOTE | `lot` | 3.7% | yes |
| 13 | DEPARTAMENTO | `apartment` | 1.1% | yes |
| 14 | MANZANA | `block` | 3.6% | yes |
| 15 | KILÓMETRO | `kilometer` | 0.1% | yes |

Pitfalls:

- A missing value is `-`, but also `--`, `---` or `----`. Treat any value made only of dashes as null, after trimming spaces.
- `DEPARTAMENTO` is the apartment number, not the region. The region comes from `ubigeo`.
- Every column is text. `number` holds values such as `S/N`, and `ubigeo` has leading zeros.
- Status and condition are truncated to 20 characters by SUNAT (`BAJA PROV. POR OFICI`). Store them as they come; do not model them as a closed enum.
- A backslash escapes the next character: `\|` is a pipe inside a value, `\\` a backslash and `\ ` a blank value. 5 rows contain an escaped pipe, in 3 of them the name. Splitting blindly gives them 17 fields and shifts their columns.
- 27 RUCs start with `00`, one is not numeric, and 4 numeric ones fail the check digit. A bad row must be counted and reported, and must not abort the sync.

## Design decisions

- **Storage.** `DATABASE_URL` is a local SQLite file, opened with `modernc.org/sqlite`, which needs no CGO. Turso Cloud was considered and postponed: #11 has the reasons.
- **Full replacement.** Each sync loads the whole file next to the live data, in a new file. Only when the load has finished and passed its checks (plausible row count, no read errors) do lookups switch to it, and only then is the previous data deleted. A failed sync discards the new data and leaves the live data untouched. Disk space must allow for both copies.
- **Search by name.** Each sync builds a full-text index (FTS5) in the new file. The ID of an entry is the RUC as a number, so matches come in RUC order. `storage.words` splits both the names and the searches, and joins initials: the registry has `S.A.C.` 20 times more often than `SAC`. Words of fewer than three characters do not match as prefixes, because reading those entries takes seconds. A registry without the index still answers lookups, and is loaded again at startup.
- **Concurrency.** SQLite allows one writer at a time, so parallel inserts do not make a local load faster. Use a bounded pipeline: one reader, `SYNC_WORKERS` parsers, one writer with large transactions. Bounded channels keep memory flat. Never run two syncs at once.
- **Schedule.** `SYNC_SCHEDULE` and `SYNC_TIMEZONE` apply until someone with the `write` scope replaces them with `PUT /v1/syncs/schedule`. The API keeps the override and a record of every run, never its data, in `<database>.sync.db`. `GET /v1/syncs/schedule` and `GET /v1/syncs` require read access. History dates include both days in `America/Lima`. Only the owner key may attribute a start to a member ID.
- **Authentication.** API keys, no user accounts. Clients send `Authorization: Bearer <key>`.
  - **Bootstrap**: whoever deploys the service sets `API_ADMIN_KEY` (at least 32 characters). It is the owner key: the API refuses to start without it, it is never stored in the database, and it is rotated by changing the variable and restarting.
  - **Scopes**: `read` (lookups and sync status), `write` (everything in `read`, plus starting and scheduling syncs) and `admin` (everything, plus managing keys). Only `API_ADMIN_KEY` has `admin`; issued keys are `read` or `write`.
  - **Endpoints**, all `admin`: `POST /v1/keys` creates a key from a name, a scope and, optionally, an owner, a limit and an expiry, and returns the secret once; `GET /v1/keys` lists them without secrets; `DELETE /v1/keys/{id}` revokes one, effective on the next request. A revoked key loses its digest but stays in the file for 12 months, with its usage.
  - Generate keys with `crypto/rand` and store only their SHA-256 digest. Compare digests in constant time, and never log a key.
  - Issued keys live in their own storage (a separate SQLite file), because the padrón data is replaced on every sync and the keys must survive it.
  - A missing, unknown, revoked or expired key gets 401; a valid key without the scope gets 403. `GET /healthz` is the only public route.
- **Usage per key.** `count` in `httpapi` adds up each request in memory, and `keys` saves the counters every 10 seconds and when the API stops, so lookups never wait for the disk. They are grouped by key, hour of UTC and operation, kept for 12 months in the keys file, and never include RUCs, searched names or secrets. `GET /v1/usage` lists the keys with their totals, and `GET /v1/usage/{id}` returns a series; both are `admin`. Reading the state of a sync is not counted, because the MCP server does it to check a key.
- **Key owner.** An optional text that says who uses a key, to filter the usage. The API has no users and gives it no meaning. A key without an owner is shared.
- **Limits and expiry of a key.** Both are optional and set when the key is created. The limit is in requests per minute and applies to what counts as usage. It is a token bucket in memory, so it starts again when the API restarts. The owner key has neither.
- **On-demand sync.** `POST /v1/syncs` (`write` scope) starts the same job as the schedule, in the background, and answers 202. If a sync is already running it answers 409. `GET /v1/syncs/latest` (`read` scope) reports its state, and `GET /v1/syncs/latest/events` (`read` scope) streams it as Server-Sent Events until the sync ends.
- **MCP.** Optional, enabled with `COMPOSE_PROFILES=mcp`. It is a thin layer over the API through the TypeScript SDK and never opens the database. It forwards the API key sent by the MCP client and stores none. The `MCP-Client` header tells the API the name and version that the client declares, which are untrusted text: `GET /v1/mcp-clients` (`admin`) lists them, up to 20 for each key. Clients of the 2026 protocol declare them in every request. Those of 2025 do it only in `initialize`, so the server returns them inside the session ID, which clients repeat, and keeps no session.
- **SDKs are written by hand**, because the API has very few endpoints. `openapi.yaml` describes the contract; a change to the API updates it, the three SDKs and their READMEs in the same pull request.

## Validation

Validate at the boundaries (environment, HTTP input, API responses) and trust the types inside.

| Language | Library |
| --- | --- |
| TypeScript | `zod` |
| Go | `github.com/go-playground/validator/v10` |
| Python | `pydantic` v2 |

## Go backend

- `cmd` only wires things together. Logic lives in `internal`, in packages named after what they provide (`storage`, `sync`), never `utils` or `common`.
- Prefer the standard library: `net/http` with method patterns, `log/slog`, `database/sql`.
- `context.Context` is the first parameter of anything that does I/O, and cancellation is honoured.
- Wrap errors with `fmt.Errorf("load config: %w", err)`. Handle or return an error, never both. No `panic` outside `main`.
- Define interfaces where they are consumed, and keep them small. No global mutable state.
- Every goroutine has an owner that waits for it and a way to stop. Use bounded channels.
- Set every server and client timeout. Stream large files; never read the padrón into memory.
- Parameterised SQL only.
- Table-driven tests, always run with `-race`.

## SDKs

All three:

- Same operations, names and errors, following each language's conventions.
- Configurable base URL, API key, timeout and HTTP client. Reasonable defaults.
- Typed errors that separate "not found", "invalid RUC", 401, 403, other API errors and network failures.
- Retry only idempotent requests, on network errors, 429 and 5xx, with backoff, jitter and `Retry-After`.
- Ignore unknown response fields, so a newer API does not break an older SDK.
- No logging, no global state, no environment variables read implicitly.
- Semantic versioning. Few dependencies: users inherit them.

TypeScript:

- ESM only, built with `tsc`, using the platform `fetch`. It must run on Node.js, Bun and Deno.
- No `any`, no non-null assertions, `import type` for types. Relative imports end in `.ts`.
- Accept an `AbortSignal`. Do not expose zod schemas in the public API.
- camelCase in the public API, even if the wire format is snake_case.

Python:

- Fully typed (`py.typed`, `mypy --strict`), supporting Python 3.10 and later.
- `httpx` for HTTP, with a sync and an async client, both usable as context managers.
- Runtime dependencies use compatible ranges, not exact pins, because users install the SDK next to other packages. `uv.lock` pins what we test.

Go:

- Package `peruruc`. `NewClient` takes functional options; methods take a context first.
- Errors work with `errors.Is` and `errors.As`. The client is safe for concurrent use.
- Exported identifiers have doc comments. Prefer zero dependencies.

## Web platform

- `src/features` has one folder per feature, with everything that only it uses. Pages in `src/app` only join them. What several features share goes to `src/components`, `src/providers`, `src/lib` or `src/utils`; a feature never imports from another one.
- The components, colours and fonts come from `packages/ui`, a shadcn/ui package with the preset `buFz2Se`. Use its colour names, such as `bg-background` and `text-muted-foreground`, and never fixed colours, so that the light and dark themes work.
- The URL holds the state of a view: the language, the open tab, the page of a table, its filters, order and search. Read and change it with `nuqs`, never with `useState`, so that a link or a reload shows the same view. Use `shallow: false` when the server has to answer the change. Never put secrets or personal data in the URL.
- The language is `?lang=en` or `?lang=es`. `src/proxy.ts` adds it when it is missing and shows the page of `src/app/[lang]`. Server components get it from `params`, and client components from `useLang`.
- Every text exists in English and Spanish, in `packages/i18n/src/web`, one file per feature, written with `defineTexts`. Numbers and dates use its helpers. Display all dates in `America/Lima` with `src/lib/time-zone.ts`.
- It runs on port 3001 in development, next to the landing page and the MCP server.

- **Design.** The approved one is described in #65, and the issue of each page names its screens. It is minimalist and rectangular. States use the `status-*` colours of `packages/ui` (`success`, `progress`, `warning`, `problem`, `neutral`), each with `-soft` for the background and `-mark` for the square, always next to a text.
- **Logos of other companies** come from `@ridemountainpig/svgl-react`. The rest of the icons come from `lucide-react`.
- **Results.** `createQueryClient` shows a toast for every failed query or operation, so a view never handles API errors by itself. The exception is a problem that the view explains in the place of the data, such as a registry that is not loaded: the query lists its code in `meta.explained`. An operation that creates, changes or deletes something declares its success text in `meta.success`. Give each new type of error its text in `src/components/error-text.tsx`.
- **One table per view.** When a page has several lists, each one goes in its own tab.
- **Lists** use the views of `src/components`: `DataTable` (TanStack Table, with the pages, filters and order done by the server), `Pager`, `ListLoading`, `ListEmpty` and `ListFailed`. On phones they hide the columns that matter less.
- **Sessions and permissions.** Every page except the sign-in calls `requireMember`, because a layout does not run on every navigation, and every internal route is made with `route`, which also limits the requests of each member. Both need a permission of `packages/auth/src/roles.ts`, the only place that says what each role can do. A test checks that no page or route is left out.
- **Calls to the API** go through the internal routes, with `getApi` on the server. The browser uses `request`, which checks the answers. `apiFailure` turns the errors of the API into the codes of `errors.ts`. The owner key never leaves the server, and `test/secrets.test.ts` checks it in the code for the browser.
- **Missing pages.** `[...path]` sends every unknown address to `not-found.tsx`, which shares `PixelPage` with the sign-in.
- After any change to the interface, look at it in the browser, on a computer and on a phone, with both themes.

### Deployment

- Optional, enabled with `COMPOSE_PROFILES=web`. Compose passes its variables without requiring them, because a deployment of only the API does not have them: the platform checks them when it starts, and stops with the name of the missing one.
- The image has the `standalone` output of Next.js on distroless Node.js, without root. Only `/tmp` and its own volume, `web`, are writable, and it never mounts the one of the API.
- `src/proxy.ts` gives each page a CSP with a new nonce, and `next.config.ts` the other headers. A library that adds a script or a style from another site does not work: do not loosen the policy for it.
- `isTooLarge` rejects bodies over 16 KiB or without a size. Every route that reads a body goes through it.
- The reverse proxy must replace `X-Forwarded-For`, which the limits of the sign-in use.

### Sign-in

- `packages/auth` hides Better Auth: `apps/web` only knows `createAuth` and the functions of `./client`. Only the routes in use are open.
- Nobody creates an account by themselves. `WEB_ADMIN_EMAILS` enter as administrators, and the rest need an invitation, which lasts 7 days and ends when they enter.
- The link of an invitation has no secret. What lets a person in is proving that the invited address is theirs, so forwarding the link is useless.
- The owner of an API key is the ID of the member. Lowering a role revokes the keys that it does not allow, and removing a person revokes all of them. A removed person loses the access first, even if the API does not answer. Everything that changes the keys of a member runs inside `team.exclusive`.
- Next.js loads the packages several times, so recognise the errors of `packages/auth` with functions such as `isTeamError`, never with `instanceof` on the server.
- Each address uses one method, the one of its first sign-in, and the other one is rejected. If the deployment disables that method, the address changes to the one that is left.
- An answer never tells whether an address has access, before its owner proves that it is theirs. The email is sent in the background for the same reason.
- Codes have 6 digits, last 10 minutes, work once and allow 3 attempts. Only their HMAC is stored. Each address can ask for 5 in 15 minutes from any IP address, because the header with the IP address can be false without a proxy.
- Accounts live in the SQLite file of the platform (`WEB_DATABASE_URL`). The API knows nothing about them, and the tokens of Google are not stored.

## Landing page

- `src/features` has one folder per section of the page, with its component and its texts in `content.ts`. `src/app/[lang]/page.tsx` only joins them, and `src/shared` holds what several sections use.
- Every text exists in English (default) and Spanish, with the types of `packages/i18n`. The language comes from the query string, `/?lang=en` or `/?lang=es`; `next.config.ts` rewrites it to a static page per language.
- Links to other sites use `ExternalLink`, which opens a new tab.
- Black, white and greys only. The exceptions are the logos, the syntax colours of the code and the states of the preview.
- The preview copies a real view of `apps/web`: its classes, its texts of `packages/i18n` and its components and colours of `packages/ui`. Change it when that view changes, and never invent parts of the interface.
- An address that does not exist shows `features/not-found`. The rewrites of `next.config.ts` choose its language.
- Sections are server components. Only what moves or reacts is a client component, and motion respects `prefers-reduced-motion`.

## Testing

Test behaviour that can break, not everything:

- **Backend**: parsing (including the pitfalls above), the sync, storage and HTTP handlers. Concurrency is the priority: no lost or duplicated rows, lookups during a swap, overlapping syncs, cancellation half way.
- **SDKs**: against a local mock server, covering success, each error type, timeouts and retries.
- Tests never call SUNAT. Use small fixtures with invented taxpayers.

## Benchmarks

Save results in `benchmarks/` as `.txt` tables with: date, hardware, rows, file size, workers, download time, load time, total time and final database size. Publish only measured numbers.

## Releases

Pushing a tag releases the services or an SDK; ordinary pushes never publish. Only the maintainer decides when. Before a release, write its changes in `CHANGELOG.md`, with the ones that break something and the steps to update.

| What | Tag | Destination |
| --- | --- | --- |
| API, MCP server and web platform | `vX.Y.Z` | Docker images on GitHub Container Registry, and a GitHub release |
| TypeScript | `sdks/typescript/vX.Y.Z` | npm |
| Python | `sdks/python/vX.Y.Z` | PyPI |
| Go | `sdks/go/vX.Y.Z` (format required by Go) | Go module proxy |

- npm and PyPI use **trusted publishing** (OIDC). Never add registry tokens to the repository.
- The tag version must match the package manifest; the workflow checks it. For TypeScript, also update `VERSION` in `src/index.ts`.
- The API, the MCP server and the web platform share one version, because the other two depend on the API and they are deployed together. Before tagging, update it in `apps/mcp/package.json`, `apps/mcp/src/app.ts`, `apps/web/package.json` and `openapi.yaml`; the workflow checks the four.
- The image names, `ghcr.io/sebastianurdaneguibisalaya/peru-ruc-lookup-api`, `-mcp` and `-web`, are public: do not rename them.
- GitHub Actions are pinned to a commit SHA with the version in a comment.
