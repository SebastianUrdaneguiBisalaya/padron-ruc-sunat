import asyncio

import httpx
import pytest
from padron_ruc_sunat import APIError, AsyncClient, Client, NetworkError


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
