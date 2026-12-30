# Contributing

Thank you for helping to improve this project. This guide explains how to set up the
repository, check a change and submit it. By taking part, you agree to follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

Do not report security vulnerabilities in public issues. Follow the
[security policy](SECURITY.md) instead.

## Before you start

Open an issue, or comment on an existing one, before you write code. Describe the problem
and the expected result. This lets us agree on the scope before you invest time in it.

## Set up the repository

You need:

| Tool | Version | Used for |
| --- | --- | --- |
| [Go](https://go.dev/dl/) | 1.26.1 or later | API and Go SDK |
| [Bun](https://bun.sh) | 1.4.2 | MCP server, TypeScript SDK, web platform and landing page |
| [uv](https://docs.astral.sh/uv/) | A recent version | Python SDK. It installs Python if needed. |
| [Docker](https://docs.docker.com/get-docker/) with Compose | A recent version | Production images (optional) |

Fork the repository, clone your fork and install the dependencies:

```sh
git clone https://github.com/<your-user>/peru-ruc-lookup.git
cd peru-ruc-lookup
make install
```

This also installs the Git hooks, which check the TypeScript code before each commit and
push.

### Run the services locally

```sh
export API_ADMIN_KEY="$(openssl rand -hex 32)"
make dev-api
```

The API listens on port 8080 and stores its data in `padron.db`, in the current directory.
With an empty database it immediately downloads the full registry, about 400 MB. In
another terminal, `make dev-mcp` starts the MCP server on port 3000.

`make dev-api` does not read `.env`: export any other variable that you want to change.

### Run the web platform locally

The platform needs the API, and a key of [Resend](https://resend.com) or an OAuth client of Google
to sign in. Write its configuration in `apps/web/.env`, which Git ignores:

```ini
WEB_URL=http://localhost:3001
WEB_AUTH_SECRET=      # openssl rand -hex 32
WEB_ADMIN_EMAILS=you@example.com
WEB_RESEND_API_KEY=   # and WEB_EMAIL_FROM, or the two variables of Google
WEB_EMAIL_FROM=
API_ADMIN_KEY=        # the one that you exported for the API
```

With the API running, `make dev-web` starts the platform at <http://localhost:3001>. The README
describes [every variable](README.md#variables-of-the-platform), and the
[guide of the platform](apps/web/README.md) its sign-in and structure. The tests need none of this:
they use a simulated API and send no emails.

`make dev-www` starts the landing page, which needs no configuration.

## Commands

| Command | Description |
| --- | --- |
| `make` | List the available commands |
| `make install` | Install the dependencies of every workspace |
| `make dev-api` | Run the API |
| `make dev-mcp` | Run the MCP server and reload it on changes |
| `make dev-web` | Run the web platform and reload it on changes |
| `make ui-add button input` | Add one or several shadcn/ui components to `packages/ui` (maintainer only) |
| `make dev-www` | Run the landing page and reload it on changes |
| `make format` | Format every language |
| `make lint` | Check the format and lint every language |
| `make typecheck` | Check the TypeScript and Python types |
| `make test` | Run every test suite |
| `make build` | Build the API binary, the TypeScript packages and the websites |
| `make check` | Run `lint`, `typecheck`, `test` and `build` |
| `make bench` | [Benchmark](#benchmarks) a full sync |
| `make clean` | Remove build output and tool caches |
| `make up` | Build and start the Docker services enabled in `.env` |
| `make up-mcp`, `make up-web` | The same, always including the MCP server or the web platform |
| `make ps`, `make logs` | Show the state or the logs of the Docker services |
| `make down` | Stop the Docker services and keep the data |

## Repository structure

| Path | Content |
| --- | --- |
| `apps/api` | HTTP API and registry sync (Go) |
| `apps/mcp` | Optional MCP server (TypeScript) |
| `apps/web` | Web platform for the team of a deployment (Next.js) |
| `apps/www` | Landing page (Next.js) |
| `packages/auth` | Sign-in, team and roles of the web platform |
| `packages/i18n` | Languages and formats of both websites, and the texts of the web platform |
| `packages/ui` | shadcn/ui components, styles and themes of the web platform |
| `sdks/typescript`, `sdks/python`, `sdks/go` | Client SDKs |
| `benchmarks` | Measured sync results |
| `openapi.yaml` | API contract |

[AGENTS.md](AGENTS.md) records the format of the source file, the design decisions and the
conventions of each language. Read the sections that affect your change.

## Guidelines

- Write code, comments, documentation and commits in English.
- Keep each change focused on one issue.
- Add tests for behavior that can break. Tests must never call SUNAT: use small fixtures
  with invented taxpayers.
- When you change the API, update `openapi.yaml` and the three SDKs in the same pull request.
- In the web platform, write every text in English and Spanish, keep the filters and the pages in the
  URL, and show the dates in Lima time.
- Build the views with the components of `packages/ui`, without editing them. If one is missing, say
  so in the issue: only the maintainer adds components.
- After a change to the interface, look at it on a computer and on a phone, with both themes.
- Prefer the standard library to a new dependency. Pin exact versions and commit the lock
  files. The runtime dependencies of the Python SDK use compatible ranges instead.
- Never commit secrets, databases or registry files.

## Submit a pull request

1. Create a branch from an updated `main`, named `type/<issue-number>-short-title`. For
   example, `fix/7-handle-empty-input`.
2. Make the change and update the documentation that it affects.
3. Run `make check`. There is no continuous integration for pull requests, so this is the
   check that counts.
4. Commit as `type(scope): subject`: imperative, lowercase, without a final period and
   with at most 72 characters. The scope is optional. For example,
   `fix(api): reject an empty name`.
5. Open a pull request to `main`. Give it a title in the same format, explain what changed
   and why, say how you tested it, and end with `Closes #<issue-number>`.

The commit types are `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`,
`ci`, `chore` and `revert`. Mark a breaking change with `!` after the type or scope, and
explain it in a `BREAKING CHANGE:` footer.

The maintainer reviews and merges pull requests, and publishes the releases.

## Benchmarks

`make bench` downloads the registry once, measures syncs with one, two and four workers,
and writes a dated table in `benchmarks/`. Run it on an idle machine with at least 10 GB
free in the temporary directory. It uses temporary databases and ignores `DATABASE_URL`.

| Variable | Description |
| --- | --- |
| `BENCH_ZIP` | Path of an existing archive, to skip the download. A new path keeps the downloaded file there; it must be on the same volume as `TMPDIR`. |
| `BENCH_HARDWARE` | Chip, core count, memory and operating system, to include in the table |

Publish only measured numbers.

## License

By contributing, you agree that your contribution is distributed under the
[MIT License](LICENSE).
