# Security policy

## Supported versions

Security fixes are made on the `main` branch and included in the next release of each
affected package. Older versions do not receive separate fixes, so keep your deployment
and SDKs up to date.

## Report a vulnerability

**Do not open a public issue, discussion or pull request.** Report it privately through
GitHub:

1. Open the [new advisory form](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/security/advisories/new).
   You can also find it in the **Security** tab of the repository, under
   **Report a vulnerability**.
2. Include as much of the following as you can:
   - the affected component: API, MCP server, web platform, SDK or Docker image;
   - the version or commit;
   - the steps to reproduce the problem, or a proof of concept;
   - the impact, and any mitigation that you know of.
3. Remove real API keys and any other secret from the report.

The maintainer will discuss the report with you in the private advisory. If the
vulnerability is confirmed, the fix and the advisory are published together, and you are
credited unless you prefer to stay anonymous. Please keep the details private until then.

## Scope

This policy covers the code in this repository. Examples of vulnerabilities are:

- access without a valid key, or beyond the scope of a key;
- access to the web platform without an invitation, or beyond the role of a member;
- exposure of an API key in a response, a log or an error;
- injection, or a request that makes the service unavailable;
- a way to load data that does not come from the configured source.

Errors in the taxpayer data come from SUNAT and are not vulnerabilities. Report a
vulnerability in a dependency to its own project, unless this project uses it in an
unsafe way.

Test only against your own deployment. Do not test against SUNAT or against services that
other people run.

## Secure your deployment

- Generate `API_ADMIN_KEY` with `openssl rand -hex 32`, keep it out of version control and
  use it only to manage keys.
- Give each client its own key with the narrowest scope, and revoke the keys that are no
  longer used.
- Publish the services through a reverse proxy with HTTPS. Keep `BIND_ADDRESS=127.0.0.1`
  so that the ports are not reachable directly.
- Never send an API key to a browser. Call the API from your own server.
- Keys have no limit of requests by default. Set one when you
  [create them](README.md#limit-a-key), and limit the requests without a key in the reverse
  proxy if you expose the API to the Internet.
- Generate `WEB_AUTH_SECRET` with `openssl rand -hex 32`, apart from the owner key.
- The proxy of the web platform must replace the `X-Forwarded-For` header with the address of
  the client. Otherwise anyone can avoid the limit of sign-in attempts of each address.
- The web platform holds the owner key, so publish it only if your team needs it, and give the
  administrator role to few people.
- Keep a private backup of the key database and of the accounts, and update the images regularly.

If a key leaks, revoke it with `DELETE /v1/keys/{id}`. If the owner key leaks, change
`API_ADMIN_KEY`, recreate the API container, and review the issued keys: whoever had it
could have created others.

If `WEB_AUTH_SECRET` leaks, change it and run `docker compose up -d`: every session ends, and
everyone signs in again. The accounts and the invitations remain.
