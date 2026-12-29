import sys
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.user import User

from .test_dashboard import _household

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from personal_hub import set_hub_access  # noqa: E402


@pytest.mark.asyncio
async def test_hub_is_not_found_without_the_flag(client: AsyncClient) -> None:
    # Admin on purpose: the role grants nothing here.
    admin, _, _ = await _household(client)

    response = await client.get("/api/v1/me/hub/access", headers=admin)

    assert response.status_code == 404
    assert response.json()["type"] == "not_found"


@pytest.mark.asyncio
async def test_hub_opens_only_for_the_enabled_user(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    admin, papa, _ = await _household(client)
    await db_session.execute(
        update(User)
        .where(User.email == "daniel@example.com")
        .values(personal_hub_enabled=True)
    )

    opened = await client.get("/api/v1/me/hub/access", headers=admin)

    assert opened.status_code == 200
    assert opened.json() == {"enabled": True}
    denied = await client.get("/api/v1/me/hub/access", headers=papa)
    assert denied.status_code == 404


@pytest.mark.asyncio
async def test_auth_me_reports_the_flag(client: AsyncClient, db_session: AsyncSession) -> None:
    admin, _, _ = await _household(client)
    before = await client.get("/api/v1/auth/me", headers=admin)
    assert before.json()["personal_hub_enabled"] is False

    await set_hub_access(db_session, "daniel@example.com", True)

    after = await client.get("/api/v1/auth/me", headers=admin)
    assert after.json()["personal_hub_enabled"] is True


@pytest.mark.asyncio
async def test_profile_update_cannot_enable_the_hub(client: AsyncClient) -> None:
    admin, _, _ = await _household(client)

    await client.patch(
        "/api/v1/me/profile",
        json={"display_name": "Daniel", "personal_hub_enabled": True},
        headers=admin,
    )

    me = await client.get("/api/v1/auth/me", headers=admin)
    assert me.json()["personal_hub_enabled"] is False


@pytest.mark.asyncio
async def test_the_script_switches_access_on_and_off(make_user, db_session: AsyncSession) -> None:
    await make_user(email="daniel@example.com")
    stored = select(User.personal_hub_enabled).where(User.email == "daniel@example.com")

    assert await set_hub_access(db_session, "daniel@example.com", True) is True
    assert await db_session.scalar(stored) is True
    assert await set_hub_access(db_session, "daniel@example.com", False) is True
    assert await db_session.scalar(stored) is False


@pytest.mark.asyncio
async def test_the_script_reports_an_unknown_email(db_session: AsyncSession) -> None:
    assert await set_hub_access(db_session, "nobody@example.com", True) is False
