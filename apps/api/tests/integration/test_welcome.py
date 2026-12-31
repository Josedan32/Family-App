"""Whether each person has been through the welcome."""

import pytest
from httpx import AsyncClient

from .test_dashboard import _household

WELCOME = "/api/v1/me/welcome"


async def _state(client: AsyncClient, headers: dict) -> str:
    return (await client.get("/api/v1/auth/me", headers=headers)).json()["welcome"]


@pytest.mark.asyncio
async def test_a_new_person_ends_only_their_own_welcome(client: AsyncClient) -> None:
    admin, papa, _ = await _household(client)
    assert (await _state(client, admin), await _state(client, papa)) == ("pending", "pending")

    for _ in range(2):
        ended = await client.put(WELCOME, json={"state": "done"}, headers=papa)
        assert ended.status_code == 204

    assert (await _state(client, admin), await _state(client, papa)) == ("pending", "done")


@pytest.mark.asyncio
@pytest.mark.parametrize("state", ["pending", "offered", "", None])
async def test_nothing_else_can_be_stored(client: AsyncClient, state: str | None) -> None:
    admin, _, _ = await _household(client)

    refused = await client.put(WELCOME, json={"state": state}, headers=admin)

    assert refused.status_code == 422
    assert await _state(client, admin) == "pending"


@pytest.mark.asyncio
async def test_it_needs_a_session(client: AsyncClient) -> None:
    assert (await client.put(WELCOME, json={"state": "done"})).status_code == 401
