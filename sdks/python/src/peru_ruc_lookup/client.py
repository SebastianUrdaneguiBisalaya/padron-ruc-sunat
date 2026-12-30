from __future__ import annotations

import asyncio
import random
import re
import time
from collections.abc import AsyncGenerator, Generator, Mapping, Sequence
from datetime import date, datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Literal, TypeVar
from urllib.parse import urlencode

import httpx
from pydantic import BaseModel, Field, TypeAdapter, ValidationError

Scope = Literal["read", "write"]
LookupStatus = Literal["found", "not_found", "invalid"]
UsageInterval = Literal["day", "hour"]
SyncStatus = Literal["running", "succeeded", "unchanged", "failed"]
SyncStage = Literal["downloading", "verifying", "loading", "indexing"]
T = TypeVar("T")
_ID = r"^[0-9a-f]{32}$"
_EVENTS = "/v1/syncs/latest/events"
_WATCH_ATTEMPTS = 5


class Taxpayer(BaseModel):
    """A registry entry. RUC and address fields preserve leading zeros."""

    ruc: str = Field(pattern=r"^[0-9]{11}$")
    name: str = Field(min_length=1)
    status: str = Field(min_length=1)
    condition: str | None
    ubigeo: str | None
    street_type: str | None
    street_name: str | None
    zone_code: str | None
    zone_type: str | None
    number: str | None
    interior: str | None
    lot: str | None
    apartment: str | None
    block: str | None
    kilometer: str | None


class LookupResult(BaseModel):
    """What happened with one RUC of a lookup of several."""

    ruc: str
    status: LookupStatus
    """Invalid means that it is not eleven digits."""
    taxpayer: Taxpayer | None
    """None unless the status is found."""


class _LookupResults(BaseModel):
    results: list[LookupResult]


class TaxpayerPage(BaseModel):
    """Part of the registry, in ascending RUC order."""

    items: list[Taxpayer]
    count: int = Field(ge=0)
    """Number of items in this page."""
    total: int = Field(ge=0)
    """Number of taxpayers in the registry, or of matches in all the pages of a search."""


def _lookup_path(ruc: str) -> str:
    if not isinstance(ruc, str) or not re.fullmatch(r"[0-9]{11}", ruc):
        raise InvalidRUCError("Invalid RUC")
    return "/v1/ruc/" + ruc


def _results(response: httpx.Response, rucs: Sequence[str]) -> list[LookupResult]:
    results = _decode(response, TypeAdapter(_LookupResults)).results
    if len(results) != len(rucs):
        raise _response_error(response)
    for ruc, result in zip(rucs, results, strict=True):
        row = result.taxpayer
        if (
            (row is not None) != (result.status == "found")
            or (result.status != "invalid" and result.ruc != ruc)
            or (row is not None and row.ruc != ruc)
        ):
            raise _response_error(response)
    return results


def _list_path(limit: int | None, offset: int | None, after: str | None, search: str | None) -> str:
    query: dict[str, int | str] = {}
    if limit is not None:
        query["limit"] = limit
    if offset is not None:
        query["offset"] = offset
    if after is not None:
        _lookup_path(after)  # rejects a malformed RUC
        query["after"] = after
    if search is not None:
        query["search"] = search
    return "/v1/ruc" + ("?" + urlencode(query) if query else "")


def _page(response: httpx.Response) -> TaxpayerPage:
    page = _decode(response, TypeAdapter(TaxpayerPage))
    if page.count != len(page.items):
        raise _response_error(response)
    return page


def _taxpayer(response: httpx.Response, ruc: str) -> Taxpayer:
    row = _decode(response, TypeAdapter(Taxpayer))
    if row.ruc != ruc:
        raise _response_error(response)
    return row


class SyncProgress(BaseModel):
    """How far a running sync has got."""

    stage: SyncStage
    percent: float | None = Field(ge=0, le=100)
    """Of the stage. None when it cannot be measured."""
    bytes_received: int = Field(ge=0)
    """It goes back if the download has to start again."""
    bytes_total: int | None
    """None while the size of the file is unknown."""
    rows_loaded: int = Field(ge=0)
    """Rows that lookups do not see until the sync succeeds."""
    rows_rejected: int = Field(ge=0)


class Sync(BaseModel):
    """State of a registry sync."""

    status: SyncStatus
    started_at: datetime
    finished_at: datetime | None
    """None while the sync is running."""
    rows_loaded: int = Field(ge=0)
    """0 unless this sync replaced the data."""
    rows_rejected: int = Field(ge=0)
    error: str | None
    """None unless the sync failed."""
    progress: SyncProgress | None
    """None unless the sync is running."""


class SyncActor(BaseModel):
    source: Literal["startup", "schedule", "api_key", "member"]
    identity: str | None = None
    name: str | None = None


class SyncEntry(Sync):
    actor: SyncActor


class SyncPage(BaseModel):
    items: list[SyncEntry]
    total: int = Field(ge=0)


class SyncSchedule(BaseModel):
    expression: str
    timezone: str
    next_run: datetime


class Key(BaseModel):
    """An issued key without its secret."""

    # Version 0.1.0 of the API sends only the ID, the name and the scope.
    id: str = Field(pattern=_ID)
    name: str = Field(min_length=1)
    scope: Scope
    owner: str | None = None
    """Who uses the key. None if it belongs to nobody in particular."""
    requests_per_minute: int | None = Field(default=None, ge=1)
    """None without a limit."""
    expires_at: datetime | None = None
    """None if the key does not expire."""
    created_at: datetime | None = None
    """None for keys created by version 0.1.0 of the API."""
    last_used_at: datetime | None = None
    """None if it has not been used."""
    revoked_at: datetime | None = None
    """None while the key is active."""


class CreatedKey(Key):
    """A new key whose secret is available only at creation."""

    secret: str = Field(min_length=1, repr=False)


class Usage(BaseModel):
    """Requests added up."""

    requests: int = Field(ge=0)
    errors: int = Field(ge=0)
    """Requests that failed. A RUC that is not in the registry is not a failure."""
    rucs: int = Field(ge=0)
    """Well-formed RUCs looked up. Lists and searches do not count."""
    average_latency_ms: float | None = Field(ge=0)
    """None without requests."""


class KeyUsage(Usage):
    """Usage of a key, active or revoked."""

    key: Key


class UsagePage(BaseModel):
    """Usage of some keys, in creation order."""

    items: list[KeyUsage]
    count: int = Field(ge=0)
    """Number of items in this page."""
    total: int = Field(ge=0)
    """Number of keys in all the pages."""


class OperationUsage(Usage):
    """Usage of an operation, such as lookup or search."""

    operation: str


class UsagePoint(Usage):
    """Usage in a day or an hour."""

    start: datetime


class KeyUsageDetail(KeyUsage):
    """Usage of a key over time."""

    operations: list[OperationUsage]
    """Only the operations with requests."""
    points: list[UsagePoint]
    """Every day or hour of the range in order, also those without requests."""


class McpClient(BaseModel):
    """An MCP client that used a key. It declares its name and version: they prove nothing."""

    name: str | None
    """None if the client did not declare it."""
    version: str | None
    """None if the client did not declare it."""
    last_used_at: datetime
    key: Key


class McpClientPage(BaseModel):
    """MCP clients, from the last to the first that used its key."""

    items: list[McpClient]
    count: int = Field(ge=0)
    """Number of items in this page."""
    total: int = Field(ge=0)
    """Number of clients in all the pages."""


def _mcp_client_page(response: httpx.Response) -> McpClientPage:
    page = _decode(response, TypeAdapter(McpClientPage))
    if page.count != len(page.items):
        raise _response_error(response)
    return page


def _key_input(
    name: str,
    scope: Scope,
    owner: str | None,
    requests_per_minute: int | None,
    expires_at: datetime | None,
) -> dict[str, object]:
    body: dict[str, object] = {"name": name, "scope": scope}
    if owner is not None:
        body["owner"] = owner
    if requests_per_minute is not None:
        body["requests_per_minute"] = requests_per_minute
    if expires_at is not None:
        body["expires_at"] = expires_at.astimezone(timezone.utc).isoformat()
    return body


def _query_path(path: str, **values: object) -> str:
    query = {
        name.rstrip("_"): value.isoformat() if isinstance(value, date) else value
        for name, value in values.items()
        if value is not None
    }
    return path + ("?" + urlencode(query) if query else "")


def _usage_page(response: httpx.Response) -> UsagePage:
    page = _decode(response, TypeAdapter(UsagePage))
    if page.count != len(page.items):
        raise _response_error(response)
    return page


class APIError(Exception):
    """Unexpected status or invalid response. Missing error details are None."""

    def __init__(self, status: int, code: str | None = None, message: str | None = None) -> None:
        self.status = status
        self.code = code
        self.message = message
        super().__init__(f"Unexpected API response (HTTP {status})")


class UnauthorizedError(APIError):
    """The API rejected the credential (401)."""


class ForbiddenError(APIError):
    """The key lacks the required scope (403)."""


class NotFoundError(APIError):
    """The taxpayer or the key does not exist, or no sync has run yet (404)."""


class InvalidRUCError(ValueError):
    """The RUC is malformed or the API rejected it as invalid."""


class NetworkError(Exception):
    """The connection failed or timed out. See __cause__ for the HTTPX error."""


class _ErrorBody(BaseModel):
    code: str
    message: str = Field(min_length=1)
    secret: object = None


def _response_error(response: httpx.Response) -> APIError | InvalidRUCError:
    status = response.status_code
    code = message = None
    try:
        body = _ErrorBody.model_validate_json(response.content)
    except ValidationError:
        pass
    else:
        # Do not expose credentials echoed by a server or proxy.
        key = response.request.headers.get("Authorization", "").removeprefix("Bearer ")
        code, message = body.code, body.message
        for secret in (key, body.secret):
            if isinstance(secret, str) and secret:
                code = code.replace(secret, "[redacted]")
                message = message.replace(secret, "[redacted]")

    if status == 400 and code == "invalid_ruc":
        return InvalidRUCError("Invalid RUC")
    if status == 401:
        return UnauthorizedError(status, code, message)
    if status == 403:
        return ForbiddenError(status, code, message)
    if status == 404 and code in ("ruc_not_found", "sync_not_found", "key_not_found"):
        return NotFoundError(status, code, message)
    return APIError(status, code, message)


def _decode(response: httpx.Response, adapter: TypeAdapter[T]) -> T:
    try:
        return adapter.validate_json(response.content, strict=True)
    except ValidationError:
        # Raise outside the handler so validation inputs cannot leak through __context__.
        pass
    raise _response_error(response)


def _key_path(key_id: str, collection: str = "keys") -> str:
    if not re.fullmatch(_ID, key_id):
        raise ValueError("Invalid key ID")
    return f"/v1/{collection}/{key_id}"


def _retry_after(response: httpx.Response) -> float:
    value = response.headers.get("Retry-After", "0")
    try:
        if value.isdecimal():
            return float(value)
        return max(0.0, parsedate_to_datetime(value).timestamp() - time.time())
    except (ValueError, OverflowError, TypeError):
        return 0.0


def _event(line: str) -> Sync | None:
    """Return the state in a line of the stream. The API sends each one in a single line."""
    if not line.startswith("data:"):
        return None
    try:
        return Sync.model_validate_json(line[5:], strict=True)
    except ValidationError:
        pass
    raise APIError(200)


def _watch_wait(response: httpx.Response, timeout: float, error: Exception) -> float:
    """Return how long to wait before connecting again, or raise if it would not help."""
    wait = _retry_after(response)
    if wait > timeout or (response.status_code != 429 and not response.is_server_error):
        raise error
    return wait


def _watch_delay(failures: int, wait: float, error: Exception) -> float:
    if failures == _WATCH_ATTEMPTS:
        raise error
    return max(wait, 0.5 * 2 ** (failures - 1) + random.random() * 0.1)


class Client:
    """Use `with Client(api_key) as client` for automatic cleanup.

    Supply a bearer key and optionally a base URL and timeout in seconds.
    A supplied HTTPX client stays open. Requests try up to three times on
    network failures, 429 and 5xx, except that starting a sync and creating a key run
    once. Streaming has its own policy.
    """

    def __init__(
        self,
        api_key: str,
        *,
        base_url: str = "http://127.0.0.1:8080",
        timeout: float = 10,
        http_client: httpx.Client | None = None,
    ) -> None:
        self._headers = {"Authorization": "Bearer " + api_key}
        self._url = base_url.rstrip("/")
        self._timeout = timeout
        self._owns_client = http_client is None
        self._http = http_client or httpx.Client(trust_env=False, timeout=timeout)

    def __enter__(self) -> Client:
        return self

    def __exit__(self, *args: object) -> None:
        self.close()

    def close(self) -> None:
        """Close the HTTP client if the SDK created it."""
        if self._owns_client:
            self._http.close()

    def _request(
        self,
        method: str,
        status: int,
        path: str,
        body: Mapping[str, object] | None = None,
        retry: bool = True,
    ) -> httpx.Response:
        for attempt in range(3):
            wait = 0.0
            try:
                response = self._http.request(
                    method,
                    self._url + path,
                    headers=self._headers,
                    json=body,
                    timeout=self._timeout,
                    follow_redirects=False,
                )
            except httpx.RequestError as exc:
                if not retry or attempt == 2:
                    raise NetworkError("Request failed") from exc
            else:
                if response.status_code == status:
                    return response
                wait = _retry_after(response)
                if (
                    not retry
                    or attempt == 2
                    or wait > self._timeout
                    or (response.status_code != 429 and not response.is_server_error)
                ):
                    raise _response_error(response)
            time.sleep(max(wait, 0.1 * 2**attempt + random.random() * 0.1))
        raise AssertionError("Unreachable")

    def lookup(self, ruc: str) -> Taxpayer:
        """Look up eleven ASCII digits. Raises NotFoundError for an absent RUC."""
        response = self._request("GET", 200, _lookup_path(ruc))
        return _taxpayer(response, ruc)

    def lookup_many(self, rucs: Sequence[str]) -> list[LookupResult]:
        """Look up from 1 to 100 RUCs in one request.

        Return one result for each, in the same order. An invalid or missing RUC does not
        affect the others, and does not raise.
        """
        response = self._request("POST", 200, "/v1/ruc/batch", body={"rucs": list(rucs)})
        return _results(response, rucs)

    def list_taxpayers(
        self,
        *,
        limit: int | None = None,
        offset: int | None = None,
        after: str | None = None,
        search: str | None = None,
    ) -> TaxpayerPage:
        """Return a page of the registry in ascending RUC order.

        The limit goes from 1 to 100, and is 50 by default. A deep offset is slow: to read
        the whole registry, pass in after the last RUC of the previous page. Offset and
        after cannot be combined. Raises InvalidRUCError if after is malformed.

        With search, return only the taxpayers whose name has all its words, in any order.
        Case and accents do not matter. Three or more characters also match the start of a
        word.
        """
        response = self._request("GET", 200, _list_path(limit, offset, after, search))
        return _page(response)

    def start_sync(self) -> Sync:
        """Start a sync in the background. Fails with status 409 if one is running."""
        response = self._request("POST", 202, "/v1/syncs", retry=False)
        return _decode(response, TypeAdapter(Sync))

    def start_sync_as(self, member: str) -> Sync:
        """Start on behalf of a member with the owner key."""
        response = self._request("POST", 202, "/v1/syncs", {"member": member}, retry=False)
        return _decode(response, TypeAdapter(Sync))

    def list_syncs(
        self,
        *,
        from_: date | None = None,
        to: date | None = None,
        limit: int | None = None,
        offset: int | None = None,
    ) -> SyncPage:
        """Newest first, including both dates in Lima."""
        path = _query_path("/v1/syncs", from_=from_, to=to, limit=limit, offset=offset)
        response = self._request("GET", 200, path)
        return _decode(response, TypeAdapter(SyncPage))

    def get_sync_schedule(self) -> SyncSchedule:
        response = self._request("GET", 200, "/v1/syncs/schedule")
        return _decode(response, TypeAdapter(SyncSchedule))

    def update_sync_schedule(self, expression: str, timezone: str) -> SyncSchedule:
        response = self._request(
            "PUT", 200, "/v1/syncs/schedule", {"expression": expression, "timezone": timezone}
        )
        return _decode(response, TypeAdapter(SyncSchedule))

    def latest_sync(self) -> Sync:
        """Return the latest sync. Raises NotFoundError if no sync has run."""
        response = self._request("GET", 200, "/v1/syncs/latest")
        return _decode(response, TypeAdapter(Sync))

    def watch_sync(self) -> Generator[Sync, None, None]:
        """Yield the state of the running sync about once per second, until its final state.

        If no sync is running it yields only the most recent one, and it raises
        NotFoundError if there is none. It reconnects when the connection is cut, and
        gives up after 5 failures in a row. The timeout applies to the wait for each
        state, not to the whole call.
        """
        failures = 0
        while True:
            wait = 0.0
            error: Exception = NetworkError("The stream was cut")
            try:
                with self._http.stream(
                    "GET",
                    self._url + _EVENTS,
                    headers=self._headers,
                    timeout=self._timeout,
                    follow_redirects=False,
                ) as response:
                    if response.status_code == 200:
                        for line in response.iter_lines():
                            sync = _event(line)
                            if sync is None:
                                continue
                            failures = 0
                            yield sync
                            if sync.status != "running":
                                return
                    else:
                        response.read()
                        error = _response_error(response)
                        wait = _watch_wait(response, self._timeout, error)
            except httpx.RequestError as exc:
                error = NetworkError("Request failed")
                error.__cause__ = exc
            failures += 1
            time.sleep(_watch_delay(failures, wait, error))

    def create_key(
        self,
        name: str,
        scope: Scope,
        *,
        owner: str | None = None,
        requests_per_minute: int | None = None,
        expires_at: datetime | None = None,
    ) -> CreatedKey:
        """Create a key as admin. Save its secret before discarding the result.

        The owner is who uses the key, for example a user ID, to filter the usage. Leave it
        out for a key that several people share. A key over its limit of requests per minute,
        up to 1000000, gets status 429. By default a key has no limit and does not expire.
        """
        response = self._request(
            "POST",
            201,
            "/v1/keys",
            body=_key_input(name, scope, owner, requests_per_minute, expires_at),
            retry=False,
        )
        return _decode(response, TypeAdapter(CreatedKey))

    def list_keys(self) -> list[Key]:
        """List the keys that are not revoked, without secrets. Requires admin."""
        response = self._request("GET", 200, "/v1/keys")
        return _decode(response, TypeAdapter(list[Key]))

    def revoke_key(self, key_id: str) -> None:
        """Revoke a key as admin. An absent key also counts as success."""
        self._request("DELETE", 204, _key_path(key_id))

    def list_usage(
        self,
        *,
        from_: date | None = None,
        to: date | None = None,
        timezone: str | None = None,
        owner: str | None = None,
        limit: int | None = None,
        offset: int | None = None,
    ) -> UsagePage:
        """Return a page of the keys, active and revoked, with their usage. Requires admin.

        The range includes both days and has up to 12 months. It is the last 30 days by
        default. The time zone is an IANA name, and UTC by default. The limit goes from 1
        to 100, and is 50 by default. With owner, return only its keys.
        """
        path = _query_path(
            "/v1/usage",
            from_=from_,
            to=to,
            timezone=timezone,
            owner=owner,
            limit=limit,
            offset=offset,
        )
        return _usage_page(self._request("GET", 200, path))

    def key_usage(
        self,
        key_id: str,
        *,
        from_: date | None = None,
        to: date | None = None,
        timezone: str | None = None,
        interval: UsageInterval | None = None,
    ) -> KeyUsageDetail:
        """Return the usage of a key by day, or by hour in up to 31 days. Requires admin.

        The range is that of list_usage. Raises NotFoundError if there is no such key, or if
        it was revoked more than 12 months ago.
        """
        path = _query_path(
            _key_path(key_id, "usage"), from_=from_, to=to, timezone=timezone, interval=interval
        )
        response = self._request("GET", 200, path)
        return _decode(response, TypeAdapter(KeyUsageDetail))

    def list_mcp_clients(
        self,
        *,
        owner: str | None = None,
        limit: int | None = None,
        offset: int | None = None,
    ) -> McpClientPage:
        """Return a page of the MCP clients that used each key. Requires admin.

        They go from the last to the first. The limit goes from 1 to 100, and is 50 by
        default. With owner, return only the clients of its keys.
        """
        path = _query_path("/v1/mcp-clients", owner=owner, limit=limit, offset=offset)
        return _mcp_client_page(self._request("GET", 200, path))


class AsyncClient:
    """Use `async with AsyncClient(api_key) as client` for automatic cleanup.

    Supply a bearer key and optionally a base URL and timeout in seconds.
    A supplied HTTPX client stays open. Requests try up to three times on
    network failures, 429 and 5xx, except that starting a sync and creating a key run
    once. Streaming has its own policy.
    """

    def __init__(
        self,
        api_key: str,
        *,
        base_url: str = "http://127.0.0.1:8080",
        timeout: float = 10,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        self._headers = {"Authorization": "Bearer " + api_key}
        self._url = base_url.rstrip("/")
        self._timeout = timeout
        self._owns_client = http_client is None
        self._http = http_client or httpx.AsyncClient(trust_env=False, timeout=timeout)

    async def __aenter__(self) -> AsyncClient:
        return self

    async def __aexit__(self, *args: object) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        """Close the HTTP client if the SDK created it."""
        if self._owns_client:
            await self._http.aclose()

    async def _request(
        self,
        method: str,
        status: int,
        path: str,
        body: Mapping[str, object] | None = None,
        retry: bool = True,
    ) -> httpx.Response:
        for attempt in range(3):
            wait = 0.0
            try:
                response = await self._http.request(
                    method,
                    self._url + path,
                    headers=self._headers,
                    json=body,
                    timeout=self._timeout,
                    follow_redirects=False,
                )
            except httpx.RequestError as exc:
                if not retry or attempt == 2:
                    raise NetworkError("Request failed") from exc
            else:
                if response.status_code == status:
                    return response
                wait = _retry_after(response)
                if (
                    not retry
                    or attempt == 2
                    or wait > self._timeout
                    or (response.status_code != 429 and not response.is_server_error)
                ):
                    raise _response_error(response)
            await asyncio.sleep(max(wait, 0.1 * 2**attempt + random.random() * 0.1))
        raise AssertionError("Unreachable")

    async def lookup(self, ruc: str) -> Taxpayer:
        """Look up eleven ASCII digits. Raises NotFoundError for an absent RUC."""
        response = await self._request("GET", 200, _lookup_path(ruc))
        return _taxpayer(response, ruc)

    async def lookup_many(self, rucs: Sequence[str]) -> list[LookupResult]:
        """Look up from 1 to 100 RUCs in one request.

        Return one result for each, in the same order. An invalid or missing RUC does not
        affect the others, and does not raise.
        """
        response = await self._request("POST", 200, "/v1/ruc/batch", body={"rucs": list(rucs)})
        return _results(response, rucs)

    async def list_taxpayers(
        self,
        *,
        limit: int | None = None,
        offset: int | None = None,
        after: str | None = None,
        search: str | None = None,
    ) -> TaxpayerPage:
        """Return a page of the registry in ascending RUC order.

        The limit goes from 1 to 100, and is 50 by default. A deep offset is slow: to read
        the whole registry, pass in after the last RUC of the previous page. Offset and
        after cannot be combined. Raises InvalidRUCError if after is malformed.

        With search, return only the taxpayers whose name has all its words, in any order.
        Case and accents do not matter. Three or more characters also match the start of a
        word.
        """
        response = await self._request("GET", 200, _list_path(limit, offset, after, search))
        return _page(response)

    async def start_sync(self) -> Sync:
        """Start a sync in the background. Fails with status 409 if one is running."""
        response = await self._request("POST", 202, "/v1/syncs", retry=False)
        return _decode(response, TypeAdapter(Sync))

    async def start_sync_as(self, member: str) -> Sync:
        """Start on behalf of a member with the owner key."""
        response = await self._request("POST", 202, "/v1/syncs", {"member": member}, retry=False)
        return _decode(response, TypeAdapter(Sync))

    async def list_syncs(
        self,
        *,
        from_: date | None = None,
        to: date | None = None,
        limit: int | None = None,
        offset: int | None = None,
    ) -> SyncPage:
        """Newest first, including both dates in Lima."""
        path = _query_path("/v1/syncs", from_=from_, to=to, limit=limit, offset=offset)
        response = await self._request("GET", 200, path)
        return _decode(response, TypeAdapter(SyncPage))

    async def get_sync_schedule(self) -> SyncSchedule:
        response = await self._request("GET", 200, "/v1/syncs/schedule")
        return _decode(response, TypeAdapter(SyncSchedule))

    async def update_sync_schedule(self, expression: str, timezone: str) -> SyncSchedule:
        response = await self._request(
            "PUT", 200, "/v1/syncs/schedule", {"expression": expression, "timezone": timezone}
        )
        return _decode(response, TypeAdapter(SyncSchedule))

    async def latest_sync(self) -> Sync:
        """Return the latest sync. Raises NotFoundError if no sync has run."""
        response = await self._request("GET", 200, "/v1/syncs/latest")
        return _decode(response, TypeAdapter(Sync))

    async def watch_sync(self) -> AsyncGenerator[Sync, None]:
        """Yield the state of the running sync about once per second, until its final state.

        If no sync is running it yields only the most recent one, and it raises
        NotFoundError if there is none. It reconnects when the connection is cut, and
        gives up after 5 failures in a row. The timeout applies to the wait for each
        state, not to the whole call.
        """
        failures = 0
        while True:
            wait = 0.0
            error: Exception = NetworkError("The stream was cut")
            try:
                async with self._http.stream(
                    "GET",
                    self._url + _EVENTS,
                    headers=self._headers,
                    timeout=self._timeout,
                    follow_redirects=False,
                ) as response:
                    if response.status_code == 200:
                        async for line in response.aiter_lines():
                            sync = _event(line)
                            if sync is None:
                                continue
                            failures = 0
                            yield sync
                            if sync.status != "running":
                                return
                    else:
                        await response.aread()
                        error = _response_error(response)
                        wait = _watch_wait(response, self._timeout, error)
            except httpx.RequestError as exc:
                error = NetworkError("Request failed")
                error.__cause__ = exc
            failures += 1
            await asyncio.sleep(_watch_delay(failures, wait, error))

    async def create_key(
        self,
        name: str,
        scope: Scope,
        *,
        owner: str | None = None,
        requests_per_minute: int | None = None,
        expires_at: datetime | None = None,
    ) -> CreatedKey:
        """Create a key as admin. Save its secret before discarding the result.

        The owner is who uses the key, for example a user ID, to filter the usage. Leave it
        out for a key that several people share. A key over its limit of requests per minute,
        up to 1000000, gets status 429. By default a key has no limit and does not expire.
        """
        response = await self._request(
            "POST",
            201,
            "/v1/keys",
            body=_key_input(name, scope, owner, requests_per_minute, expires_at),
            retry=False,
        )
        return _decode(response, TypeAdapter(CreatedKey))

    async def list_keys(self) -> list[Key]:
        """List the keys that are not revoked, without secrets. Requires admin."""
        response = await self._request("GET", 200, "/v1/keys")
        return _decode(response, TypeAdapter(list[Key]))

    async def revoke_key(self, key_id: str) -> None:
        """Revoke a key as admin. An absent key also counts as success."""
        await self._request("DELETE", 204, _key_path(key_id))

    async def list_usage(
        self,
        *,
        from_: date | None = None,
        to: date | None = None,
        timezone: str | None = None,
        owner: str | None = None,
        limit: int | None = None,
        offset: int | None = None,
    ) -> UsagePage:
        """Return a page of the keys, active and revoked, with their usage. Requires admin.

        The range includes both days and has up to 12 months. It is the last 30 days by
        default. The time zone is an IANA name, and UTC by default. The limit goes from 1
        to 100, and is 50 by default. With owner, return only its keys.
        """
        path = _query_path(
            "/v1/usage",
            from_=from_,
            to=to,
            timezone=timezone,
            owner=owner,
            limit=limit,
            offset=offset,
        )
        return _usage_page(await self._request("GET", 200, path))

    async def key_usage(
        self,
        key_id: str,
        *,
        from_: date | None = None,
        to: date | None = None,
        timezone: str | None = None,
        interval: UsageInterval | None = None,
    ) -> KeyUsageDetail:
        """Return the usage of a key by day, or by hour in up to 31 days. Requires admin.

        The range is that of list_usage. Raises NotFoundError if there is no such key, or if
        it was revoked more than 12 months ago.
        """
        path = _query_path(
            _key_path(key_id, "usage"), from_=from_, to=to, timezone=timezone, interval=interval
        )
        response = await self._request("GET", 200, path)
        return _decode(response, TypeAdapter(KeyUsageDetail))

    async def list_mcp_clients(
        self,
        *,
        owner: str | None = None,
        limit: int | None = None,
        offset: int | None = None,
    ) -> McpClientPage:
        """Return a page of the MCP clients that used each key. Requires admin.

        They go from the last to the first. The limit goes from 1 to 100, and is 50 by
        default. With owner, return only the clients of its keys.
        """
        path = _query_path("/v1/mcp-clients", owner=owner, limit=limit, offset=offset)
        return _mcp_client_page(await self._request("GET", 200, path))
