# Changelog

The versions of the services (API, MCP server and web platform) and of the three SDKs. Before
version 1.0.0, a minor version can change something that already existed: those changes are marked as
**breaking**.

## 0.2.0

### Added

- **Web platform.** An optional website where a team looks up one or many taxpayers, manages its API
  keys and follows the syncs. See how to [deploy it](README.md#deploy-the-platform).
- **More lookups.** Look up [up to 100 RUCs](README.md#look-up-several-taxpayers) in one request, and
  [list the registry or search it by name](README.md#list-and-search-the-registry).
- **API keys.** Each key can have an owner, [a limit and an expiry](README.md#limit-a-key), and the API
  records [its usage](README.md#see-the-usage-of-each-key).
- **Syncs.** See their history, and [change the schedule](README.md#start-and-follow-a-sync) without
  restarting the service.
- **MCP server.** Two new tools, `lookup_rucs` and `search_taxpayers`. The API lists the MCP clients
  that used each key.
- **SDKs.** All these operations, in TypeScript, Python and Go.

### Changed

- **Breaking, only in the TypeScript SDK.** The third parameter of `createKey` is now its options, and
  the signal is the fourth: `createKey(name, scope, signal)` becomes
  `createKey(name, scope, {}, signal)`.
- The errors for something that does not exist, such as `NotFoundError`, also cover API keys.

### Update from 0.1.0

The API keys are kept. The first start runs a sync that adds the index of names: meanwhile the lookups
work, and a search answers HTTP 503 with `search_unavailable`. That sync needs the
[free disk space](README.md#requirements) of any other.

1. Back up the API keys, because the new version changes the format of their file:

   ```sh
   docker compose stop api
   docker compose cp api:/data/padron.db.keys.db ./keys-backup.db
   ```

2. Download the new Docker Compose file. If you changed yours, apply those changes again:

   ```sh
   curl -fsSLO https://raw.githubusercontent.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/main/docker-compose.yml
   ```

3. If `.env` sets `IMAGE_VERSION`, change it to `0.2.0`. It needs no other change, unless you want to
   [deploy the web platform](README.md#deploy-the-platform).

4. Download the images and start the service:

   ```sh
   docker compose pull
   docker compose up -d --wait
   ```

To update an SDK, install version 0.2.0 with your package manager.

## 0.1.0

First version: the API, the MCP server, and the SDKs for TypeScript, Python and Go. See its
[release](https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/releases/tag/v0.1.0).
