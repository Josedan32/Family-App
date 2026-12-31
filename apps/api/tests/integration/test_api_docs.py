import pytest
from httpx import ASGITransport, AsyncClient

from family_api.config import get_settings
from family_api.main import create_app


@pytest.mark.parametrize(("environment", "status"), [("production", 404), ("development", 200)])
async def test_the_api_describes_itself_only_outside_production(
    monkeypatch: pytest.MonkeyPatch, environment: str, status: int
) -> None:
    monkeypatch.setattr(get_settings(), "environment", environment)
    transport = ASGITransport(app=create_app())
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        for path in ("/docs", "/redoc", "/openapi.json"):
            assert (await client.get(path)).status_code == status, path
        assert (await client.get("/api/v1/health")).status_code == 200
