from datetime import date
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.contribution import ContributionPeriod
from family_api.ids import new_id


async def _admin_and_papa(client: AsyncClient) -> tuple[dict, dict, str]:
    registered = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "daniel@example.com",
            "password": "correct-horse-battery",
            "display_name": "Daniel",
        },
    )
    admin = {"Authorization": f"Bearer {registered.json()['access_token']}"}
    await client.post(
        "/api/v1/households", json={"name": "Familia Hernández"}, headers=admin
    )
    invite = await client.post(
        "/api/v1/households/current/invites",
        json={"role_granted": "adult"},
        headers=admin,
    )
    registered_papa = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "papa@example.com",
            "password": "correct-horse-battery",
            "display_name": "Papá",
        },
    )
    papa = {"Authorization": f"Bearer {registered_papa.json()['access_token']}"}
    await client.post(
        "/api/v1/households/join", json={"code": invite.json()["code"]}, headers=papa
    )
    listed = await client.get("/api/v1/households/current", headers=admin)
    papa_id = next(
        m["id"] for m in listed.json()["members"] if m["display_name"] == "Papá"
    )
    return admin, papa, papa_id


PERIOD = {"period_month": "2026-09-01", "goal_amount_minor": 2_000_000}


@pytest.mark.asyncio
async def test_admin_can_open_a_period(client: AsyncClient) -> None:
    admin, _, _ = await _admin_and_papa(client)
    response = await client.post(
        "/api/v1/contribution-periods", json=PERIOD, headers=admin
    )

    assert response.status_code == 201
    body = response.json()
    assert body["goal_amount_minor"] == 2_000_000
    assert body["status"] == "open"


@pytest.mark.asyncio
async def test_non_admin_cannot_open_a_period(client: AsyncClient) -> None:
    """FR-M4-01: setting the household target is an admin capability."""
    _, papa, _ = await _admin_and_papa(client)
    response = await client.post(
        "/api/v1/contribution-periods", json=PERIOD, headers=papa
    )

    assert response.status_code == 403
    assert response.json()["type"] == "forbidden_role"


@pytest.mark.asyncio
async def test_a_second_period_in_the_same_month_is_rejected(
    client: AsyncClient,
) -> None:
    admin, _, _ = await _admin_and_papa(client)
    await client.post("/api/v1/contribution-periods", json=PERIOD, headers=admin)
    response = await client.post(
        "/api/v1/contribution-periods", json=PERIOD, headers=admin
    )

    assert response.status_code == 409
    assert response.json()["type"] == "period_exists"


@pytest.mark.asyncio
async def test_admin_can_set_pledges(client: AsyncClient) -> None:
    """FR-M4-02."""
    admin, _, papa_id = await _admin_and_papa(client)
    created = await client.post(
        "/api/v1/contribution-periods", json=PERIOD, headers=admin
    )
    period_id = created.json()["id"]

    response = await client.put(
        f"/api/v1/contribution-periods/{period_id}/pledges",
        json={"pledges": [{"member_id": papa_id, "expected_amount_minor": 1_000_000}]},
        headers=admin,
    )

    assert response.status_code == 200
    current = await client.get("/api/v1/contribution-periods/current", headers=admin)
    papa = next(m for m in current.json()["members"] if m["member_id"] == papa_id)
    assert papa["pledged_minor"] == 1_000_000


@pytest.mark.asyncio
async def test_setting_pledges_replaces_the_previous_set(client: AsyncClient) -> None:
    admin, _, papa_id = await _admin_and_papa(client)
    created = await client.post(
        "/api/v1/contribution-periods", json=PERIOD, headers=admin
    )
    period_id = created.json()["id"]

    for amount in (1_000_000, 600_000):
        await client.put(
            f"/api/v1/contribution-periods/{period_id}/pledges",
            json={"pledges": [{"member_id": papa_id, "expected_amount_minor": amount}]},
            headers=admin,
        )

    current = await client.get("/api/v1/contribution-periods/current", headers=admin)
    papa = next(m for m in current.json()["members"] if m["member_id"] == papa_id)
    assert papa["pledged_minor"] == 600_000


@pytest.mark.asyncio
async def test_get_period_by_id_returns_detail(client: AsyncClient) -> None:
    admin, _, papa_id = await _admin_and_papa(client)
    created = await client.post(
        "/api/v1/contribution-periods", json=PERIOD, headers=admin
    )
    period_id = created.json()["id"]
    await client.put(
        f"/api/v1/contribution-periods/{period_id}/pledges",
        json={"pledges": [{"member_id": papa_id, "expected_amount_minor": 1_000_000}]},
        headers=admin,
    )

    response = await client.get(
        f"/api/v1/contribution-periods/{period_id}", headers=admin
    )

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == period_id
    assert body["status"] == "open"
    papa = next(m for m in body["members"] if m["member_id"] == papa_id)
    assert papa["pledged_minor"] == 1_000_000


@pytest.mark.asyncio
async def test_get_period_by_id_not_found(client: AsyncClient) -> None:
    admin, _, _ = await _admin_and_papa(client)
    missing_id = "00000000-0000-0000-0000-000000000000"

    response = await client.get(
        f"/api/v1/contribution-periods/{missing_id}", headers=admin
    )

    assert response.status_code == 404
    assert response.json()["type"] == "not_found"


@pytest.mark.asyncio
async def test_get_period_by_id_denies_cross_household_access(
    client: AsyncClient,
) -> None:
    admin, _, _ = await _admin_and_papa(client)
    created = await client.post(
        "/api/v1/contribution-periods", json=PERIOD, headers=admin
    )
    period_id = created.json()["id"]

    outsider_registered = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "outsider@example.com",
            "password": "correct-horse-battery",
            "display_name": "Vecina",
        },
    )
    outsider = {
        "Authorization": f"Bearer {outsider_registered.json()['access_token']}"
    }
    await client.post(
        "/api/v1/households", json={"name": "Otra Familia"}, headers=outsider
    )

    response = await client.get(
        f"/api/v1/contribution-periods/{period_id}", headers=outsider
    )

    assert response.status_code == 404
    assert response.json()["type"] == "not_found"


@pytest.mark.asyncio
async def test_a_closed_period_rejects_target_changes(client: AsyncClient) -> None:
    """FR-M4-08."""
    admin, _, _ = await _admin_and_papa(client)
    created = await client.post(
        "/api/v1/contribution-periods", json=PERIOD, headers=admin
    )
    period_id = created.json()["id"]
    await client.post(
        f"/api/v1/contribution-periods/{period_id}/close", headers=admin
    )

    response = await client.patch(
        f"/api/v1/contribution-periods/{period_id}",
        json={"goal_amount_minor": 3_000_000},
        headers=admin,
    )

    assert response.status_code == 409
    assert response.json()["type"] == "period_closed"


@pytest.mark.asyncio
async def test_admin_can_reopen_a_closed_period(client: AsyncClient) -> None:
    admin, _, _ = await _admin_and_papa(client)
    created = await client.post(
        "/api/v1/contribution-periods", json=PERIOD, headers=admin
    )
    period_id = created.json()["id"]
    await client.post(
        f"/api/v1/contribution-periods/{period_id}/close", headers=admin
    )

    response = await client.post(
        f"/api/v1/contribution-periods/{period_id}/reopen", headers=admin
    )

    assert response.status_code == 200
    assert response.json()["status"] == "open"


@pytest.mark.asyncio
async def test_non_admin_cannot_reopen_a_period(client: AsyncClient) -> None:
    admin, papa, _ = await _admin_and_papa(client)
    created = await client.post(
        "/api/v1/contribution-periods", json=PERIOD, headers=admin
    )
    period_id = created.json()["id"]
    await client.post(
        f"/api/v1/contribution-periods/{period_id}/close", headers=admin
    )

    response = await client.post(
        f"/api/v1/contribution-periods/{period_id}/reopen", headers=papa
    )

    assert response.status_code == 403
    assert response.json()["type"] == "forbidden_role"


@pytest.mark.asyncio
async def test_reopening_a_period_fails_while_another_is_open(
    client: AsyncClient,
) -> None:
    """Only one period is ever open at a time (`get_open_period` assumes it)."""
    admin, _, _ = await _admin_and_papa(client)
    first = await client.post(
        "/api/v1/contribution-periods", json=PERIOD, headers=admin
    )
    first_id = first.json()["id"]
    await client.post(f"/api/v1/contribution-periods/{first_id}/close", headers=admin)

    second = await client.post(
        "/api/v1/contribution-periods",
        json={"period_month": "2026-10-01", "goal_amount_minor": 2_000_000},
        headers=admin,
    )
    assert second.json()["status"] == "open"

    response = await client.post(
        f"/api/v1/contribution-periods/{first_id}/reopen", headers=admin
    )

    assert response.status_code == 409
    assert response.json()["type"] == "period_already_open"


async def _daniel_id(client: AsyncClient, admin: dict) -> str:
    listed = await client.get("/api/v1/households/current", headers=admin)
    return next(m["id"] for m in listed.json()["members"] if m["display_name"] == "Daniel")


@pytest.mark.asyncio
async def test_a_period_can_be_created_with_what_each_member_owes(
    client: AsyncClient,
) -> None:
    admin, _, papa_id = await _admin_and_papa(client)
    daniel_id = await _daniel_id(client, admin)

    created = await client.post(
        "/api/v1/contribution-periods",
        json={
            **PERIOD,
            "pledges": [
                {"member_id": papa_id, "expected_amount_minor": 1_200_000},
                {"member_id": daniel_id, "expected_amount_minor": 800_000},
            ],
        },
        headers=admin,
    )
    assert created.status_code == 201

    detail = await client.get(
        f"/api/v1/contribution-periods/{created.json()['id']}", headers=admin
    )
    pledged = {m["member_id"]: m["pledged_minor"] for m in detail.json()["members"]}
    assert pledged == {papa_id: 1_200_000, daniel_id: 800_000}


@pytest.mark.asyncio
async def test_a_pledge_for_someone_outside_the_household_is_rejected(
    client: AsyncClient,
) -> None:
    admin, _, _ = await _admin_and_papa(client)
    period = await client.post("/api/v1/contribution-periods", json=PERIOD, headers=admin)

    stranger = await client.post(
        "/api/v1/auth/register",
        json={"email": "otro@example.com", "password": "correct-horse-battery",
              "display_name": "Otro"},
    )
    stranger_headers = {"Authorization": f"Bearer {stranger.json()['access_token']}"}
    await client.post("/api/v1/households", json={"name": "Otro hogar"}, headers=stranger_headers)
    stranger_id = (
        await client.get("/api/v1/households/current", headers=stranger_headers)
    ).json()["members"][0]["id"]

    response = await client.put(
        f"/api/v1/contribution-periods/{period.json()['id']}/pledges",
        json={"pledges": [{"member_id": stranger_id, "expected_amount_minor": 1_000}]},
        headers=admin,
    )

    assert response.status_code == 404


@pytest.mark.asyncio
async def test_the_same_member_twice_is_rejected(client: AsyncClient) -> None:
    admin, _, papa_id = await _admin_and_papa(client)
    period = await client.post("/api/v1/contribution-periods", json=PERIOD, headers=admin)

    response = await client.put(
        f"/api/v1/contribution-periods/{period.json()['id']}/pledges",
        json={"pledges": [
            {"member_id": papa_id, "expected_amount_minor": 1_000},
            {"member_id": papa_id, "expected_amount_minor": 2_000},
        ]},
        headers=admin,
    )

    assert response.status_code == 422


@pytest.mark.asyncio
async def test_the_period_reports_what_each_member_still_owes_and_the_pledged_total(
    client: AsyncClient,
) -> None:
    """Computed here so the page never does arithmetic on money."""
    admin, papa, papa_id = await _admin_and_papa(client)
    daniel_id = await _daniel_id(client, admin)
    created = await client.post(
        "/api/v1/contribution-periods",
        json={
            **PERIOD,
            "pledges": [
                {"member_id": papa_id, "expected_amount_minor": 1_200_000},
                {"member_id": daniel_id, "expected_amount_minor": 800_000},
            ],
        },
        headers=admin,
    )
    period_id = created.json()["id"]
    await client.post(
        f"/api/v1/contribution-periods/{period_id}/contributions",
        json={"amount_minor": 1_500_000, "paid_on": "2026-09-05"},
        headers=papa,
    )

    detail = (await client.get(f"/api/v1/contribution-periods/{period_id}", headers=admin)).json()

    missing = {m["member_id"]: m["missing_minor"] for m in detail["members"]}
    assert missing == {papa_id: 0, daniel_id: 800_000}
    assert detail["pledged_minor"] == 2_000_000


async def _open(client: AsyncClient, admin: dict) -> str:
    created = await client.post("/api/v1/contribution-periods", json=PERIOD, headers=admin)
    return f"/api/v1/contribution-periods/{created.json()['id']}"


@pytest.mark.asyncio
async def test_correcting_the_goal_moves_every_total_that_depends_on_it(
    client: AsyncClient,
) -> None:
    admin, papa, _ = await _admin_and_papa(client)
    path = await _open(client, admin)
    await client.post(
        f"{path}/contributions",
        json={"amount_minor": 500_000, "paid_on": "2026-09-03"}, headers=papa,
    )

    response = await client.patch(path, json={"goal_amount_minor": 1_000_000}, headers=admin)

    assert response.status_code == 200
    detail = (await client.get(path, headers=papa)).json()
    assert (detail["goal_amount_minor"], detail["collected_minor"]) == (1_000_000, 500_000)
    assert detail["progress"] == 0.5
    listed = (await client.get("/api/v1/contribution-periods", headers=papa)).json()
    assert listed[0]["goal_amount_minor"] == 1_000_000


@pytest.mark.asyncio
async def test_the_goal_of_a_closed_period_stays(client: AsyncClient) -> None:
    admin, _, _ = await _admin_and_papa(client)
    path = await _open(client, admin)
    await client.post(f"{path}/close", headers=admin)

    response = await client.patch(path, json={"goal_amount_minor": 1}, headers=admin)

    assert (response.status_code, response.json()["type"]) == (409, "period_closed")


@pytest.mark.asyncio
async def test_only_an_administrator_of_the_household_corrects_the_goal(
    client: AsyncClient,
) -> None:
    admin, papa, _ = await _admin_and_papa(client)
    path = await _open(client, admin)
    registered = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "vecino@example.com", "password": "correct-horse-battery",
            "display_name": "Vecino",
        },
    )
    neighbour = {"Authorization": f"Bearer {registered.json()['access_token']}"}
    await client.post("/api/v1/households", json={"name": "Vecinos"}, headers=neighbour)

    by_member = await client.patch(path, json={"goal_amount_minor": 1}, headers=papa)
    by_neighbour = await client.patch(path, json={"goal_amount_minor": 1}, headers=neighbour)

    assert (by_member.status_code, by_member.json()["type"]) == (403, "forbidden_role")
    assert by_neighbour.status_code == 404


@pytest.mark.asyncio
@pytest.mark.parametrize("goal", [0, -1, 2**63])
async def test_a_goal_that_cannot_be_is_rejected(client: AsyncClient, goal: int) -> None:
    admin, _, _ = await _admin_and_papa(client)
    path = await _open(client, admin)

    response = await client.patch(path, json={"goal_amount_minor": goal}, headers=admin)

    assert response.status_code == 422


JANUARY = {"period_month": "2027-01-01", "goal_amount_minor": 2_000_000}
DECEMBER = {"period_month": "2026-12-01", "goal_amount_minor": 2_000_000}


@pytest.mark.asyncio
async def test_a_period_cannot_be_opened_while_another_is_open(client: AsyncClient) -> None:
    admin, _, _ = await _admin_and_papa(client)
    december = await client.post("/api/v1/contribution-periods", json=DECEMBER, headers=admin)

    rejected = await client.post("/api/v1/contribution-periods", json=JANUARY, headers=admin)

    assert rejected.status_code == 409
    assert rejected.json()["type"] == "period_already_open"
    assert rejected.json()["title"] == "Ya hay un periodo abierto. Ciérralo primero"
    listed = await client.get("/api/v1/contribution-periods", headers=admin)
    assert [p["period_month"] for p in listed.json()] == ["2026-12-01"]

    await client.post(
        f"/api/v1/contribution-periods/{december.json()['id']}/close", headers=admin
    )
    created = await client.post("/api/v1/contribution-periods", json=JANUARY, headers=admin)
    assert created.status_code == 201


@pytest.mark.asyncio
async def test_a_repeated_month_is_period_exists_even_with_another_open(
    client: AsyncClient,
) -> None:
    admin, _, _ = await _admin_and_papa(client)
    december = await client.post("/api/v1/contribution-periods", json=DECEMBER, headers=admin)
    await client.post(
        f"/api/v1/contribution-periods/{december.json()['id']}/close", headers=admin
    )
    await client.post("/api/v1/contribution-periods", json=JANUARY, headers=admin)

    repeated = await client.post("/api/v1/contribution-periods", json=DECEMBER, headers=admin)

    assert repeated.status_code == 409
    assert repeated.json()["type"] == "period_exists"


@pytest.mark.asyncio
async def test_two_periods_left_open_are_listed_and_closed_one_by_one(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    admin, _, _ = await _admin_and_papa(client)
    december = await client.post("/api/v1/contribution-periods", json=DECEMBER, headers=admin)
    first = await db_session.get(ContributionPeriod, UUID(december.json()["id"]))
    assert first is not None
    second = ContributionPeriod(
        id=new_id(), household_id=first.household_id, period_month=date(2027, 1, 1),
        goal_amount_minor=2_000_000, status="open",
    )
    db_session.add(second)
    await db_session.flush()

    async def statuses() -> list[str]:
        listed = await client.get("/api/v1/contribution-periods", headers=admin)
        return [p["status"] for p in listed.json()]

    assert await statuses() == ["open", "open"]
    await client.post(f"/api/v1/contribution-periods/{second.id}/close", headers=admin)
    assert await statuses() == ["closed", "open"]
    await client.post(f"/api/v1/contribution-periods/{first.id}/close", headers=admin)
    assert await statuses() == ["closed", "closed"]
