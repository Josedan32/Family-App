import pytest
from httpx import AsyncClient

from .test_dashboard import _household

OWN = [
    "/me/monthly-summary",
    "/me/transactions",
    "/dashboard",
    "/household-expenses",
]
MEMBER = ["income", "expenses", "monthly-summary"]


async def _set_everything(client: AsyncClient, headers: dict, level: str) -> None:
    response = await client.put(
        "/api/v1/me/visibility",
        json={m: level for m in ("income", "expenses", "savings", "debts")},
        headers=headers,
    )
    assert response.status_code == 200


@pytest.mark.asyncio
@pytest.mark.parametrize("period", ["2026-13", "0000-01", "2026", "septiembre"])
async def test_an_invalid_period_is_a_422_in_spanish(client: AsyncClient, period: str) -> None:
    admin, papa, papa_id = await _household(client)
    await _set_everything(client, papa, "public")

    for path in OWN + [f"/members/{papa_id}/{view}" for view in MEMBER]:
        response = await client.get(f"/api/v1{path}?period={period}", headers=admin)
        body = response.json()
        assert (path, response.status_code) == (path, 422)
        assert (body["type"], body["title"]) == ("invalid_period", "El mes no es válido")


@pytest.mark.asyncio
@pytest.mark.parametrize("period", ["0001-01", "2026-09", "9999-12"])
async def test_a_real_month_still_answers(client: AsyncClient, period: str) -> None:
    admin, papa, papa_id = await _household(client)
    await _set_everything(client, papa, "public")

    for path in OWN + [f"/members/{papa_id}/{view}" for view in MEMBER]:
        response = await client.get(f"/api/v1{path}?period={period}", headers=admin)
        assert (path, response.status_code) == (path, 200)


@pytest.mark.asyncio
async def test_a_private_module_is_denied_before_the_period_is_read(client: AsyncClient) -> None:
    admin, papa, papa_id = await _household(client)
    await _set_everything(client, papa, "private")

    response = await client.get(
        f"/api/v1/members/{papa_id}/income?period=2026-13", headers=admin
    )
    assert (response.status_code, response.json()["type"]) == (403, "not_visible")
