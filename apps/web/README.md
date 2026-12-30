# Web platform

The web platform of Peruvian RUC Lookup, built with Next.js and Tailwind CSS. Teams use
it to look up taxpayers and manage the service. To deploy it with Docker, follow the
[main guide](../../README.md#deploy-the-platform).

From the root of the repository, write the configuration in `apps/web/.env` and start it:

```sh
make install
make dev-web
```

Open <http://localhost:3001>.

```ini
WEB_URL=http://localhost:3001
WEB_AUTH_SECRET=      # openssl rand -hex 32
WEB_ADMIN_EMAILS=you@example.com
WEB_RESEND_API_KEY=   # and WEB_EMAIL_FROM, or the two variables of Google
WEB_EMAIL_FROM=
API_ADMIN_KEY=        # the one of the API
```

## Sign-in

The platform needs the API (`make dev-api`), at `API_URL` (`http://127.0.0.1:8080` by default).

There is no free registration: the addresses in `WEB_ADMIN_EMAILS` enter as administrators, and
they invite the rest from the "Team" page. Enable one method or both. The platform does not start without one.

| Method | Variables |
| --- | --- |
| A code sent by email, with [Resend](https://resend.com) | `WEB_RESEND_API_KEY`, `WEB_EMAIL_FROM` |
| Google | `WEB_GOOGLE_CLIENT_ID`, `WEB_GOOGLE_CLIENT_SECRET` |

- **Google**: create an OAuth client of type "Web application", with the redirect URI
  `<WEB_URL>/api/auth/callback/google`.
- **Email template**: the platform has its own, in English and Spanish. To use one published in
  Resend, set its ID in `WEB_RESEND_TEMPLATE_ID`. It receives the variables `CODE`, `MINUTES` and
  `LANGUAGE` (`en` or `es`).
- **One method per address**: the first sign-in decides it, and the other one is rejected.
- **HTTPS**: `WEB_URL` must use it, except on `localhost`. The proxy in front of the platform must
  replace the `X-Forwarded-For` header with the address of the client, which limits the attempts.

The accounts are in a SQLite file, `WEB_DATABASE_URL` (`file:web.db` by default, and
`file:/data/web.db` in Docker). The code is in
[`packages/auth`](../../packages/auth).

## Bulk lookup

The "Bulk lookup" page takes pasted RUCs, a CSV file or both, up to **10,000 RUCs** and **5 MB**. The
file is read in the browser and is not stored on the server. The list is looked up in parts of 100,
and the results can be exported as CSV.

## Security of the responses

`src/proxy.ts` gives each page a Content Security Policy with a new nonce, so the browser only runs the
scripts of the platform. `next.config.ts` adds the other headers. A request with a body must declare its
size, up to 16 KiB; the rest get 413.

## Structure

| Path | Content |
| --- | --- |
| `src/app/[lang]` | Routes and layout. Pages only join the features. |
| `src/proxy.ts` | Chooses the language and keeps it in the URL |
| `src/features` | One folder per feature, with everything that only it uses |
| `src/providers` | React providers that wrap the whole application |
| `src/components` | Views made of several components that several features use |
| `src/lib` | Clients and configuration of libraries that several features use |
| `src/utils` | Small functions without state that several features use |

The URL holds the state of each view, such as the language (`?lang=es`), pages and filters, through
[nuqs](https://nuqs.dev). The texts are in [`packages/i18n`](../../packages/i18n).

A folder is created with its first file. A feature does not import from another one: what they
share goes to `components`, `providers`, `lib` or `utils`. The components, colours and fonts come from
[`packages/ui`](../../packages/ui).

## Registry

Every team member can follow the latest sync and browse history at `/syncs`. The page uses
server-sent events and checks the latest state periodically. Writers and administrators can
start syncs and change the schedule. The platform sends the member ID
to the API and resolves it to an email locally while the member belongs to the team.

Dates are displayed in Lima time. For example, `/syncs?lang=en&from=2026-12-01&to=2026-12-31&page=2`
opens the second page of syncs started in December, including both days.
