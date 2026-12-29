from __future__ import annotations

import asyncio
import random
import re
import time
from collections.abc import AsyncGenerator, Generator
from datetime import datetime
from email.utils import parsedate_to_datetime
from typing import Literal, TypeVar

import httpx
from pydantic import BaseModel, Field, TypeAdapter, ValidationError

Scope = Literal["read", "write"]
SyncStatus = Literal["running", "succeeded", "unchanged", "failed"]
SyncStage = Literal["downloading", "verifying", "loading", "indexing"]
T = TypeVar("T")
_ID = r"^[0-9a-f]{32}$"
_EVENTS = "/v1/syncs/latest/events"
_WATCH_ATTEMPTS = 5


class Taxpayer(BaseModel):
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


def _lookup_path(ruc: str) -> str:
    if not re.fullmatch(r"[0-9]{11}", ruc):
        raise ValueError("Invalid RUC")
    return "/v1/ruc/" + ruc


def _taxpayer(response: httpx.Response, ruc: str) -> Taxpayer:
    row = _decode(response, TypeAdapter(Taxpayer))
    if row.ruc != ruc:
        raise APIError(response.status_code)
    return row


class SyncProgress(BaseModel):
    """How far a running sync has got."""

    stage: SyncStage
    percent: float | None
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


class Key(BaseModel):
    id: str = Field(pattern=_ID)
    name: str = Field(min_length=1)
    scope: Scope


class CreatedKey(Key):
    secret: str = Field(min_length=1, repr=False)


class APIError(Exception):
    def __init__(self, status: int) -> None:
        self.status = status
        super().__init__(f"Unexpected API response (HTTP {status})")


class NetworkError(Exception):
    pass


def _decode(response: httpx.Response, adapter: TypeAdapter[T]) -> T:
    try:
        return adapter.validate_json(response.content)
    except ValidationError:
        raise APIError(response.status_code) from None


def _key_path(key_id: str) -> str:
    if not re.fullmatch(_ID, key_id):
        raise ValueError("Invalid key ID")
    return "/v1/keys/" + key_id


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
        return Sync.model_validate_json(line[5:])
    except ValidationError:
        raise APIError(200) from None


def _watch_wait(response: httpx.Response, timeout: float) -> float:
    """Return how long to wait before connecting again, or raise if it would not help."""
    wait = _retry_after(response)
    if wait > timeout or (response.status_code != 429 and not response.is_server_error):
        raise APIError(response.status_code)
    return wait


def _watch_delay(failures: int, wait: float, error: Exception) -> float:
    if failures == _WATCH_ATTEMPTS:
        raise error
    return max(wait, 0.5 * 2 ** (failures - 1) + random.random() * 0.1)


class Client:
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
        if self._owns_client:
            self._http.close()

    def _request(
        self, method: str, status: int, path: str, body: dict[str, str] | None = None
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
                if method == "POST" or attempt == 2:
                    raise NetworkError("Request failed") from exc
            else:
                if response.status_code == status:
                    return response
                wait = _retry_after(response)
                if (
                    method == "POST"
                    or attempt == 2
                    or wait > self._timeout
                    or (response.status_code != 429 and not response.is_server_error)
                ):
                    raise APIError(response.status_code)
            time.sleep(max(wait, 0.1 * 2**attempt + random.random() * 0.1))
        raise AssertionError("Unreachable")

    def lookup(self, ruc: str) -> Taxpayer:
        response = self._request("GET", 200, _lookup_path(ruc))
        return _taxpayer(response, ruc)

    def start_sync(self) -> Sync:
        """Start a sync in the background. Fails with status 409 if one is running."""
        response = self._request("POST", 202, "/v1/syncs")
        return _decode(response, TypeAdapter(Sync))

    def latest_sync(self) -> Sync:
        """Return the running or most recent sync. Fails with status 404 if there is none."""
        response = self._request("GET", 200, "/v1/syncs/latest")
        return _decode(response, TypeAdapter(Sync))

    def watch_sync(self) -> Generator[Sync, None, None]:
        """Yield the state of the running sync about once per second, until its final state.

        If no sync is running it yields only the most recent one, and it fails with
        status 404 if there is none. It reconnects when the connection is cut, and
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
                        error = APIError(response.status_code)
                        wait = _watch_wait(response, self._timeout)
            except httpx.RequestError as exc:
                error = NetworkError("Request failed")
                error.__cause__ = exc
            failures += 1
            time.sleep(_watch_delay(failures, wait, error))

    def create_key(self, name: str, scope: Scope) -> CreatedKey:
        response = self._request("POST", 201, "/v1/keys", body={"name": name, "scope": scope})
        return _decode(response, TypeAdapter(CreatedKey))

    def list_keys(self) -> list[Key]:
        response = self._request("GET", 200, "/v1/keys")
        return _decode(response, TypeAdapter(list[Key]))

    def revoke_key(self, key_id: str) -> None:
        self._request("DELETE", 204, _key_path(key_id))


class AsyncClient:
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
        if self._owns_client:
            await self._http.aclose()

    async def _request(
        self, method: str, status: int, path: str, body: dict[str, str] | None = None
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
                if method == "POST" or attempt == 2:
                    raise NetworkError("Request failed") from exc
            else:
                if response.status_code == status:
                    return response
                wait = _retry_after(response)
                if (
                    method == "POST"
                    or attempt == 2
                    or wait > self._timeout
                    or (response.status_code != 429 and not response.is_server_error)
                ):
                    raise APIError(response.status_code)
            await asyncio.sleep(max(wait, 0.1 * 2**attempt + random.random() * 0.1))
        raise AssertionError("Unreachable")

    async def lookup(self, ruc: str) -> Taxpayer:
        response = await self._request("GET", 200, _lookup_path(ruc))
        return _taxpayer(response, ruc)

    async def start_sync(self) -> Sync:
        """Start a sync in the background. Fails with status 409 if one is running."""
        response = await self._request("POST", 202, "/v1/syncs")
        return _decode(response, TypeAdapter(Sync))

    async def latest_sync(self) -> Sync:
        """Return the running or most recent sync. Fails with status 404 if there is none."""
        response = await self._request("GET", 200, "/v1/syncs/latest")
        return _decode(response, TypeAdapter(Sync))

    async def watch_sync(self) -> AsyncGenerator[Sync, None]:
        """Yield the state of the running sync about once per second, until its final state.

        If no sync is running it yields only the most recent one, and it fails with
        status 404 if there is none. It reconnects when the connection is cut, and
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
                        error = APIError(response.status_code)
                        wait = _watch_wait(response, self._timeout)
            except httpx.RequestError as exc:
                error = NetworkError("Request failed")
                error.__cause__ = exc
            failures += 1
            await asyncio.sleep(_watch_delay(failures, wait, error))

    async def create_key(self, name: str, scope: Scope) -> CreatedKey:
        response = await self._request("POST", 201, "/v1/keys", body={"name": name, "scope": scope})
        return _decode(response, TypeAdapter(CreatedKey))

    async def list_keys(self) -> list[Key]:
        response = await self._request("GET", 200, "/v1/keys")
        return _decode(response, TypeAdapter(list[Key]))

    async def revoke_key(self, key_id: str) -> None:
        await self._request("DELETE", 204, _key_path(key_id))
