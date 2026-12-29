import asyncio
import json
from collections.abc import AsyncIterator, Callable, Iterator
from datetime import datetime, timezone

import httpx
import pytest
from padron_ruc_sunat import APIError, AsyncClient, Client, NetworkError, Sync, client


def test_keys() -> None:
    key = {"id": "a" * 32, "scope": "read", "name": "demo"}

    def handle(req: httpx.Request) -> httpx.Response:
        assert req.headers["Authorization"] == "Bearer owner"
        if req.method == "POST":
            return httpx.Response(201, json={**key, "secret": "once"})
        if req.method == "DELETE":
            assert req.url.path == "/v1/keys/" + key["id"]
            return httpx.Response(204)
        return httpx.Response(200, json=[{**key, "extra": 1}])

    with (
        httpx.Client(transport=httpx.MockTransport(handle)) as http,
        Client("owner", http_client=http) as client,
    ):
        assert client.create_key("demo", "read").secret == "once"
        assert client.list_keys()[0].model_dump() == key
        client.revoke_key(key["id"])

    async def run() -> None:
        async with (
            httpx.AsyncClient(transport=httpx.MockTransport(handle)) as http,
            AsyncClient("owner", http_client=http) as client,
        ):
            assert (await client.create_key("demo", "read")).secret == "once"
            assert (await client.list_keys())[0].model_dump() == key
            await client.revoke_key(key["id"])

    asyncio.run(run())


@pytest.mark.parametrize("status", [401, 403, 503, 201, 0])
def test_create_error(status: int) -> None:
    calls = 0

    def handle(req: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if not status:
            raise httpx.ReadTimeout("timeout")
        return httpx.Response(status)

    with (
        httpx.Client(transport=httpx.MockTransport(handle)) as http,
        Client("owner", http_client=http) as client,
        pytest.raises(APIError if status else NetworkError) as exc,
    ):
        client.create_key("demo", "read")
    if isinstance(exc.value, APIError):
        assert exc.value.status == status
    assert calls == 1


def test_retry() -> None:
    responses = iter(
        [httpx.Response(429, headers={"Retry-After": "0"}), httpx.Response(200, json=[])]
    )
    with (
        httpx.Client(transport=httpx.MockTransport(lambda req: next(responses))) as http,
        Client("owner", http_client=http) as client,
    ):
        assert client.list_keys() == []


def test_lookup() -> None:
    data = {
        "ruc": "00123456789",
        "name": "CAFÉ PEÑA & LUNA",
        "status": "ACTIVO",
        "condition": "HABIDO",
        "ubigeo": "010101",
        "street_type": "AV.",
        "street_name": "LAS NUBES",
        "zone_code": None,
        "zone_type": None,
        "number": "S/N",
        "interior": None,
        "lot": None,
        "apartment": None,
        "block": None,
        "kilometer": None,
        "extra": True,
    }

    def handle(req: httpx.Request) -> httpx.Response:
        assert req.method == "GET"
        assert req.headers["Authorization"] == "Bearer reader"
        if req.url.path == "/v1/ruc/00123456789":
            return httpx.Response(200, json=data)
        return httpx.Response(404, json={"code": "ruc_not_found", "message": "RUC not found."})

    with (
        httpx.Client(transport=httpx.MockTransport(handle)) as http,
        Client("reader", http_client=http) as client,
    ):
        row = client.lookup("00123456789")
        assert row.street_name == "LAS NUBES" and row.lot is None
        assert "extra" not in row.model_dump()
        with pytest.raises(APIError) as exc:
            client.lookup("99999999999")
        assert exc.value.status == 404

    async def run() -> None:
        async with (
            httpx.AsyncClient(transport=httpx.MockTransport(handle)) as http,
            AsyncClient("reader", http_client=http) as client,
        ):
            assert await client.lookup("00123456789") == row
            with pytest.raises(APIError) as exc:
                await client.lookup("99999999999")
            assert exc.value.status == 404

    asyncio.run(run())


PROGRESS = {
    "stage": "loading",
    "percent": 41.7,
    "bytes_received": 9,
    "bytes_total": 9,
    "rows_loaded": 7,
    "rows_rejected": 2,
}


def test_syncs() -> None:
    running = {
        "status": "running",
        "started_at": "2026-12-28T11:00:00Z",
        "finished_at": None,
        "rows_loaded": 0,
        "rows_rejected": 0,
        "error": None,
        "progress": {**PROGRESS, "extra": True},
        "extra": True,
    }
    failed = {
        **running,
        "status": "failed",
        "finished_at": "2026-12-28T11:05:00Z",
        "error": "network down",
        "progress": None,
    }
    posts = 0

    def handle(req: httpx.Request) -> httpx.Response:
        nonlocal posts
        if req.method == "POST":
            assert req.url.path == "/v1/syncs"
            posts += 1
            return httpx.Response([202, 409, 503][posts - 1], json=running)
        assert req.url.path == "/v1/syncs/latest"
        return httpx.Response(200, json=failed)

    with (
        httpx.Client(transport=httpx.MockTransport(handle)) as http,
        Client("writer", http_client=http) as client,
    ):
        started = client.start_sync()
        assert started.status == "running" and started.finished_at is None
        assert started.started_at == datetime(2026, 12, 28, 11, tzinfo=timezone.utc)
        for status in (409, 503):
            with pytest.raises(APIError) as exc:
                client.start_sync()
            assert exc.value.status == status
        assert posts == 3
        latest = client.latest_sync()
        assert latest.status == "failed" and latest.error == "network down"

    async def run() -> None:
        nonlocal posts
        posts = 0
        async with (
            httpx.AsyncClient(transport=httpx.MockTransport(handle)) as http,
            AsyncClient("writer", http_client=http) as client,
        ):
            assert await client.start_sync() == started
            assert await client.latest_sync() == latest

    asyncio.run(run())


@pytest.mark.parametrize(("status", "body"), [(404, {}), (200, {}), (200, {"status": "other"})])
def test_latest_sync_error(status: int, body: dict[str, str]) -> None:
    transport = httpx.MockTransport(lambda req: httpx.Response(status, json=body))
    with (
        httpx.Client(transport=transport) as http,
        Client("reader", http_client=http) as client,
        pytest.raises(APIError) as exc,
    ):
        client.latest_sync()
    assert exc.value.status == status


def event(status: str) -> bytes:
    running = status == "running"
    state = {
        "status": status,
        "started_at": "2026-12-28T11:00:00Z",
        "finished_at": None if running else "2026-12-28T11:05:00Z",
        "rows_loaded": 0 if running else 10,
        "rows_rejected": 0,
        "error": None,
        "progress": PROGRESS if running else None,
    }
    return b"data: " + json.dumps(state).encode() + b"\n\n"


class CutStream(httpx.SyncByteStream, httpx.AsyncByteStream):
    """Sends one event and loses the connection."""

    def __iter__(self) -> Iterator[bytes]:
        yield event("running")
        raise httpx.ReadError("cut")

    async def __aiter__(self) -> AsyncIterator[bytes]:
        yield event("running")
        raise httpx.ReadError("cut")


def watch(handle: Callable[[httpx.Request], httpx.Response], *, asynchronous: bool) -> list[Sync]:
    transport = httpx.MockTransport(handle)
    if not asynchronous:
        with (
            httpx.Client(transport=transport) as http,
            Client("reader", http_client=http) as sync_client,
        ):
            return list(sync_client.watch_sync())

    async def run() -> list[Sync]:
        async with (
            httpx.AsyncClient(transport=transport) as http,
            AsyncClient("reader", http_client=http) as async_client,
        ):
            return [sync async for sync in async_client.watch_sync()]

    return asyncio.run(run())


@pytest.fixture
def no_delay(monkeypatch: pytest.MonkeyPatch) -> None:
    delay = client._watch_delay
    monkeypatch.setattr(client, "_watch_delay", lambda *args: delay(*args) * 0)


@pytest.mark.usefixtures("no_delay")
@pytest.mark.parametrize("asynchronous", [False, True])
def test_watch_sync_reconnects(asynchronous: bool) -> None:
    responses = iter(
        [
            httpx.Response(200, stream=CutStream()),
            httpx.Response(503),
            httpx.Response(200, content=b": comment\n\n" + event("running")),
            httpx.Response(200, content=event("running") + event("succeeded") + event("running")),
        ]
    )

    def handle(req: httpx.Request) -> httpx.Response:
        assert req.url.path == "/v1/syncs/latest/events"
        assert req.headers["Authorization"] == "Bearer reader"
        return next(responses)

    states = watch(handle, asynchronous=asynchronous)
    assert [s.status for s in states] == ["running", "running", "running", "succeeded"]
    assert states[0].progress is not None and states[0].progress.model_dump() == PROGRESS
    assert states[-1].progress is None and states[-1].rows_loaded == 10
    assert next(responses, None) is None


@pytest.mark.usefixtures("no_delay")
@pytest.mark.parametrize("asynchronous", [False, True])
@pytest.mark.parametrize(
    ("status", "body", "error", "connections"),
    [
        (404, b"", APIError, 1),
        (200, b"data: {}\n\n", APIError, 1),
        (503, b"", APIError, 5),
        (200, b"", NetworkError, 5),
    ],
)
def test_watch_sync_error(
    status: int, body: bytes, error: type[Exception], connections: int, asynchronous: bool
) -> None:
    calls = 0

    def handle(req: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(status, content=body)

    with pytest.raises(error) as exc:
        watch(handle, asynchronous=asynchronous)
    if isinstance(exc.value, APIError):
        assert exc.value.status == status
    assert calls == connections
