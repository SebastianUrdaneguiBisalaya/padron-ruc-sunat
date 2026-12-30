import asyncio
import json
import time
from collections.abc import AsyncIterator, Callable, Iterator, Mapping
from datetime import date, datetime, timedelta, timezone

import httpx
import pytest
from peru_ruc_lookup import (
    APIError,
    AsyncClient,
    Client,
    ForbiddenError,
    InvalidRUCError,
    KeyUsageDetail,
    LookupResult,
    McpClientPage,
    NetworkError,
    NotFoundError,
    Sync,
    Taxpayer,
    UnauthorizedError,
    UsagePage,
)


def test_keys() -> None:
    key = {"id": "a" * 32, "scope": "read", "name": "demo"}
    # As version 0.1.0 of the API answers.
    missing = dict.fromkeys(
        ["owner", "requests_per_minute", "expires_at", "created_at", "last_used_at", "revoked_at"]
    )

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
        assert client.list_keys()[0].model_dump() == {**key, **missing}
        client.revoke_key(key["id"])

    async def run() -> None:
        async with (
            httpx.AsyncClient(transport=httpx.MockTransport(handle)) as http,
            AsyncClient("owner", http_client=http) as client,
        ):
            assert (await client.create_key("demo", "read")).secret == "once"
            assert (await client.list_keys())[0].model_dump() == {**key, **missing}
            await client.revoke_key(key["id"])

    asyncio.run(run())


@pytest.fixture(params=[False, True], ids=["sync", "async"])
def asynchronous(request: pytest.FixtureRequest) -> bool:
    return bool(request.param)


def call(
    asynchronous: bool,
    handle: Callable[[httpx.Request], httpx.Response],
    operation: str,
    ruc: str = "00123456789",
) -> None:
    transport = httpx.MockTransport(handle)
    if not asynchronous:
        with (
            httpx.Client(transport=transport) as http,
            Client("owner", base_url="http://mock/", timeout=3, http_client=http) as sdk,
        ):
            if operation == "lookup":
                sdk.lookup(ruc)
            elif operation == "create":
                sdk.create_key("demo", "read")
            elif operation == "delete":
                sdk.revoke_key("a" * 32)
            else:
                sdk.list_keys()
        return

    async def run() -> None:
        async with (
            httpx.AsyncClient(transport=transport) as http,
            AsyncClient("owner", base_url="http://mock/", timeout=3, http_client=http) as sdk,
        ):
            if operation == "lookup":
                await sdk.lookup(ruc)
            elif operation == "create":
                await sdk.create_key("demo", "read")
            elif operation == "delete":
                await sdk.revoke_key("a" * 32)
            else:
                await sdk.list_keys()

    asyncio.run(run())


@pytest.mark.parametrize("ruc", ["123", "0123456789\uff10", "01234567890\n"])
def test_invalid_ruc(asynchronous: bool, ruc: str) -> None:
    def handle(req: httpx.Request) -> httpx.Response:
        pytest.fail("Invalid RUC reached the server")

    with pytest.raises(InvalidRUCError) as exc:
        call(asynchronous, handle, "lookup", ruc)
    assert isinstance(exc.value, ValueError)


@pytest.mark.parametrize("stream", [False, True])
@pytest.mark.parametrize(
    ("status", "code", "error"),
    [
        (400, "invalid_ruc", InvalidRUCError),
        (400, "invalid_key", APIError),
        (401, None, UnauthorizedError),
        (403, "forbidden", ForbiddenError),
        (404, "sync_not_found", NotFoundError),
        (404, "ruc_not_found", NotFoundError),
        (404, "route_not_found", APIError),
        (404, None, APIError),
    ],
)
def test_http_error(
    asynchronous: bool, stream: bool, status: int, code: str | None, error: type[Exception]
) -> None:
    def handle(req: httpx.Request) -> httpx.Response:
        if code is None:
            return httpx.Response(status, text="<html>proxy</html>")
        return httpx.Response(status, json={"code": code, "message": "failed", "extra": 1})

    with pytest.raises(error) as exc:
        if stream:
            watch(handle, asynchronous=asynchronous)
        else:
            call(asynchronous, handle, "lookup")
    assert type(exc.value) is error
    if isinstance(exc.value, APIError):
        assert exc.value.status == status
        assert exc.value.code == code
        assert exc.value.message == ("failed" if code else None)


@pytest.mark.parametrize("status", [201, 400, 403])
def test_private_error_details(asynchronous: bool, status: int) -> None:
    def handle(req: httpx.Request) -> httpx.Response:
        body = {"code": "invalid_key", "secret": "private"}
        if status == 403:
            body["message"] = "owner private"
        return httpx.Response(status, json=body)

    with pytest.raises(APIError) as exc:
        call(asynchronous, handle, "create")
    error = exc.value
    assert error.status == status
    assert error.__context__ is None
    if status != 403:
        assert error.code is error.message is None
    details = f"{error!r} {vars(error)}"
    assert "owner" not in details and "private" not in details


@pytest.fixture
def delays(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    waits: list[float] = []

    async def sleep(seconds: float) -> None:
        waits.append(seconds)

    monkeypatch.setattr(time, "sleep", waits.append)
    monkeypatch.setattr(asyncio, "sleep", sleep)
    return waits


@pytest.mark.parametrize("operation", ["list", "delete"])
def test_retry(asynchronous: bool, delays: list[float], operation: str) -> None:
    responses = iter(
        [
            httpx.Response(429, headers={"Retry-After": "2"}),
            httpx.Response(503),
            httpx.Response(204) if operation == "delete" else httpx.Response(200, json=[]),
        ]
    )
    call(asynchronous, lambda req: next(responses), operation)
    assert len(delays) == 2 and delays[0] == 2 and 0.2 <= delays[1] <= 0.31


@pytest.mark.parametrize(("operation", "attempts"), [("list", 3), ("delete", 3), ("create", 1)])
@pytest.mark.parametrize("failure", [httpx.ConnectError, httpx.ReadTimeout, None])
def test_retry_limit(
    asynchronous: bool,
    delays: list[float],
    operation: str,
    attempts: int,
    failure: type[httpx.RequestError] | None,
) -> None:
    calls = 0

    def handle(req: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        assert req.url.host == "mock" and req.extensions["timeout"]["read"] == 3
        if failure:
            raise failure("failed")
        return httpx.Response(503, json={"code": "no_data", "message": "Try later"})

    with pytest.raises(NetworkError if failure else APIError) as exc:
        call(asynchronous, handle, operation)
    assert calls == attempts and len(delays) == attempts - 1
    if failure:
        assert isinstance(exc.value.__cause__, failure)
    else:
        assert isinstance(exc.value, APIError) and exc.value.code == "no_data"


def test_lookup_many(asynchronous: bool, delays: list[float]) -> None:
    row: dict[str, object] = dict.fromkeys(Taxpayer.model_fields)
    row.update(ruc="00123456789", name="Demo", status="ACTIVO", extra=True)
    rucs = ["00123456789", "99999999999", "x"]
    found = {"ruc": rucs[0], "status": "found", "taxpayer": row, "extra": 1}
    missing = {"ruc": rucs[1], "status": "not_found", "taxpayer": None}
    invalid = {"ruc": rucs[2], "status": "invalid", "taxpayer": None}

    def lookup(*results: Mapping[str, object]) -> list[LookupResult]:
        responses = iter([httpx.Response(503), httpx.Response(200, json={"results": results})])

        def handle(req: httpx.Request) -> httpx.Response:
            assert (req.method, req.url.path) == ("POST", "/v1/ruc/batch")
            assert json.loads(req.content) == {"rucs": rucs}
            return next(responses)

        transport = httpx.MockTransport(handle)
        if not asynchronous:
            with httpx.Client(transport=transport) as http:
                return Client("reader", http_client=http).lookup_many(rucs)

        async def run() -> list[LookupResult]:
            async with httpx.AsyncClient(transport=transport) as http:
                return await AsyncClient("reader", http_client=http).lookup_many(rucs)

        return asyncio.run(run())

    results = lookup(found, missing, invalid)
    assert [result.status for result in results] == ["found", "not_found", "invalid"]
    assert results[0].taxpayer and results[0].taxpayer.name == "Demo"
    assert results[1].taxpayer is results[2].taxpayer is None
    assert len(delays) == 1
    for wrong in (
        [missing, invalid],
        [missing, found, invalid],
        [{**found, "taxpayer": None}, missing, invalid],
        [{**found, "taxpayer": {**row, "ruc": "11111111111"}}, missing, invalid],
    ):
        with pytest.raises(APIError) as exc:
            lookup(*wrong)
        assert exc.value.status == 200


def test_list_taxpayers() -> None:
    row: dict[str, object] = dict.fromkeys(Taxpayer.model_fields)
    row.update(ruc="00123456789", name="Demo", status="ACTIVO", extra=True)
    queries: list[str] = []

    def handle(req: httpx.Request) -> httpx.Response:
        assert req.method == "GET" and req.url.path == "/v1/ruc"
        query = req.url.query.decode()
        queries.append(query)
        if query == "limit=0":
            return httpx.Response(400, json={"code": "invalid_query", "message": "Invalid."})
        count = 2 if query == "limit=2" else 1
        return httpx.Response(200, json={"items": [row], "count": count, "total": 9, "extra": 1})

    with (
        httpx.Client(transport=httpx.MockTransport(handle)) as http,
        Client("reader", http_client=http) as client,
    ):
        page = client.list_taxpayers()
        assert (page.count, page.total, page.items[0].ruc) == (1, 9, "00123456789")
        client.list_taxpayers(limit=10, offset=0)
        client.list_taxpayers(after="00123456789")
        client.list_taxpayers(search="PEÑA & HIJOS")
        with pytest.raises(APIError) as exc:
            client.list_taxpayers(limit=0)
        assert (exc.value.status, exc.value.code) == (400, "invalid_query")
        with pytest.raises(APIError) as exc:
            client.list_taxpayers(limit=2)
        assert exc.value.status == 200
        with pytest.raises(InvalidRUCError):
            client.list_taxpayers(after="")
    assert queries == [
        "",
        "limit=10&offset=0",
        "after=00123456789",
        "search=PE%C3%91A+%26+HIJOS",
        "limit=0",
        "limit=2",
    ]

    async def run() -> None:
        async with (
            httpx.AsyncClient(transport=httpx.MockTransport(handle)) as http,
            AsyncClient("reader", http_client=http) as client,
        ):
            assert await client.list_taxpayers(offset=5, search="demo") == page
            assert queries[-1] == "offset=5&search=demo"
            with pytest.raises(InvalidRUCError):
                await client.list_taxpayers(after="1")

    asyncio.run(run())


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
        with pytest.raises(NotFoundError) as exc:
            client.lookup("99999999999")
        assert exc.value.status == 404

    async def run() -> None:
        async with (
            httpx.AsyncClient(transport=httpx.MockTransport(handle)) as http,
            AsyncClient("reader", http_client=http) as client,
        ):
            assert await client.lookup("00123456789") == row
            with pytest.raises(NotFoundError) as exc:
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
        if req.url.path == "/v1/syncs/schedule":
            if req.method == "PUT":
                assert json.loads(req.content) == {"expression": "0 6 * * *", "timezone": "UTC"}
            return httpx.Response(
                200,
                json={
                    "expression": "0 6 * * *",
                    "timezone": "UTC",
                    "next_run": "2026-12-29T06:00:00Z",
                },
            )
        if req.url.path == "/v1/syncs" and req.method == "GET":
            assert req.url.params["from"] == "2026-12-28"
            return httpx.Response(
                200,
                json={
                    "items": [{**failed, "actor": {"source": "member", "identity": "123"}}],
                    "total": 1,
                },
            )
        if req.method == "POST" and req.content:
            assert json.loads(req.content) == {"member": "123"}
            return httpx.Response(202, json=running)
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
        assert client.start_sync_as("123") == started
        assert client.list_syncs(from_=date(2026, 12, 28)).items[0].actor.identity == "123"
        assert client.update_sync_schedule("0 6 * * *", "UTC") == client.get_sync_schedule()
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
            assert await client.start_sync_as("123") == started
            assert (await client.list_syncs(from_=date(2026, 12, 28))).items[
                0
            ].actor.identity == "123"
            assert (
                await client.update_sync_schedule("0 6 * * *", "UTC")
                == await client.get_sync_schedule()
            )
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


@pytest.mark.parametrize("change", [{"percent": 101}, {"rows_loaded": "7"}])
def test_invalid_progress(asynchronous: bool, change: dict[str, object]) -> None:
    def handle(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=event("running", **change))

    with pytest.raises(APIError) as exc:
        watch(handle, asynchronous=asynchronous)
    assert exc.value.status == 200


def event(status: str, **progress: object) -> bytes:
    running = status == "running"
    state = {
        "status": status,
        "started_at": "2026-12-28T11:00:00Z",
        "finished_at": None if running else "2026-12-28T11:05:00Z",
        "rows_loaded": 0 if running else 10,
        "rows_rejected": 0,
        "error": None,
        "progress": {**PROGRESS, **progress} if running else None,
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


@pytest.mark.usefixtures("delays")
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


@pytest.mark.usefixtures("delays")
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


def test_watch_timeout(asynchronous: bool, delays: list[float]) -> None:
    def handle(req: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timeout")

    with pytest.raises(NetworkError) as exc:
        watch(handle, asynchronous=asynchronous)
    assert isinstance(exc.value.__cause__, httpx.ReadTimeout)
    assert len(delays) == 4


def test_usage(asynchronous: bool) -> None:
    key_id = "a" * 32
    counts = {"requests": 2, "errors": 1, "rucs": 3, "average_latency_ms": 1.5}
    empty = {"requests": 0, "errors": 0, "rucs": 0, "average_latency_ms": None}
    key = {
        "id": key_id,
        "name": "demo",
        "scope": "read",
        "owner": "user-1",
        "requests_per_minute": 60,
        "expires_at": "2027-01-01T00:00:00Z",
        "created_at": "2026-01-01T00:00:00Z",
        "last_used_at": None,
        "revoked_at": None,
    }
    requests: list[str] = []
    count = 1

    def handle(req: httpx.Request) -> httpx.Response:
        requests.append(req.url.raw_path.decode() + req.content.decode())
        if req.method == "POST":
            return httpx.Response(201, json={**key, "secret": "once"})
        if req.url.path == "/v1/usage":
            item = {"key": key, **counts}
            return httpx.Response(200, json={"items": [item], "count": count, "total": 9})
        if req.url.path != "/v1/usage/" + key_id:
            return httpx.Response(404, json={"code": "key_not_found", "message": "No key."})
        operations = [{"operation": "lookup", **counts}]
        points = [{"start": "2026-01-01T00:00:00-05:00", **empty}]
        return httpx.Response(
            200, json={"key": key, **counts, "operations": operations, "points": points}
        )

    expiry = datetime(2026, 12, 31, 19, tzinfo=timezone(timedelta(hours=-5)))
    first, last = date(2026, 1, 1), date(2026, 1, 31)

    async def run() -> tuple[str | None, UsagePage, KeyUsageDetail]:
        if asynchronous:
            async with AsyncClient(
                "owner", http_client=httpx.AsyncClient(transport=httpx.MockTransport(handle))
            ) as sdk:
                created = await sdk.create_key(
                    "demo", "read", owner="user-1", requests_per_minute=60, expires_at=expiry
                )
                page = await sdk.list_usage(
                    from_=first, to=last, timezone="America/Lima", owner="user-1", limit=1, offset=0
                )
                return created.owner, page, await sdk.key_usage(key_id, interval="hour")
        with Client(
            "owner", http_client=httpx.Client(transport=httpx.MockTransport(handle))
        ) as client:
            created = client.create_key(
                "demo", "read", owner="user-1", requests_per_minute=60, expires_at=expiry
            )
            page = client.list_usage(
                from_=first, to=last, timezone="America/Lima", owner="user-1", limit=1, offset=0
            )
            return created.owner, page, client.key_usage(key_id, interval="hour")

    owner, page, detail = asyncio.run(run())
    assert owner == "user-1"
    assert (page.count, page.total, page.items[0].rucs) == (1, 9, 3)
    assert page.items[0].key.created_at == datetime(2026, 1, 1, tzinfo=timezone.utc)
    assert (detail.requests, detail.key.id) == (2, key_id)
    assert detail.operations[0].operation == "lookup"
    assert detail.points[0].start == datetime(2026, 1, 1, 5, tzinfo=timezone.utc)
    assert detail.points[0].average_latency_ms is None
    assert requests[0].startswith("/v1/keys")
    assert json.loads(requests[0].removeprefix("/v1/keys")) == {
        "name": "demo",
        "scope": "read",
        "owner": "user-1",
        "requests_per_minute": 60,
        "expires_at": "2027-01-01T00:00:00+00:00",
    }
    assert page.items[0].key.expires_at == expiry
    assert page.items[0].key.requests_per_minute == 60
    assert requests[1:] == [
        "/v1/usage?from=2026-01-01&to=2026-01-31&timezone=America%2FLima&owner=user-1&limit=1&offset=0",
        f"/v1/usage/{key_id}?interval=hour",
    ]

    count = 2
    with Client("owner", http_client=httpx.Client(transport=httpx.MockTransport(handle))) as client:
        with pytest.raises(NotFoundError):
            client.key_usage("b" * 32)
        with pytest.raises(APIError):
            client.list_usage()
        with pytest.raises(ValueError):
            client.key_usage("../keys")


def test_mcp_clients(asynchronous: bool) -> None:
    paths: list[str] = []
    count = 1

    def handle(req: httpx.Request) -> httpx.Response:
        paths.append(req.url.raw_path.decode())
        item = {
            "name": "Assistant",
            "version": None,
            "last_used_at": "2026-01-01T00:00:00Z",
            "key": {"id": "a" * 32, "name": "demo", "scope": "read"},
        }
        return httpx.Response(200, json={"items": [item], "count": count, "total": 9})

    async def run() -> McpClientPage:
        transport = httpx.MockTransport(handle)
        if asynchronous:
            async with AsyncClient(
                "owner", http_client=httpx.AsyncClient(transport=transport)
            ) as sdk:
                return await sdk.list_mcp_clients(owner="ana", limit=1, offset=2)
        with Client("owner", http_client=httpx.Client(transport=transport)) as client:
            return client.list_mcp_clients(owner="ana", limit=1, offset=2)

    page = asyncio.run(run())
    assert (page.count, page.total) == (1, 9)
    assert (page.items[0].name, page.items[0].version) == ("Assistant", None)
    assert page.items[0].last_used_at == datetime(2026, 1, 1, tzinfo=timezone.utc)
    assert page.items[0].key.name == "demo"
    assert paths == ["/v1/mcp-clients?owner=ana&limit=1&offset=2"]
    count = 2
    with pytest.raises(APIError):
        asyncio.run(run())
