"""What removing a member closes, and what it must leave as it was (FR-M1-08, INV-R-03)."""

from datetime import date, timedelta

import pytest
import pytest_asyncio
from httpx import AsyncClient

from .test_contribution_periods import _admin_and_papa

API = "/api/v1"
TODAY = date.today()


class Family:
    """Daniel (admin) and Papá, with an open period Papá pledged and paid into."""

    def __init__(self, client: AsyncClient, admin: dict, papa: dict, papa_id: str) -> None:
        self.client, self.admin, self.papa, self.papa_id = client, admin, papa, papa_id
        self.period_id = ""

    async def get(self, path: str, headers: dict | None = None):
        return (await self.client.get(f"{API}{path}", headers=headers or self.admin)).json()

    async def remove_papa(self) -> None:
        response = await self.client.delete(
            f"{API}/households/current/members/{self.papa_id}", headers=self.admin
        )
        assert response.status_code == 204

    async def admin_id(self) -> str:
        return (await self.get("/households/current"))["my_member_id"]


@pytest_asyncio.fixture
async def family(client: AsyncClient) -> Family:
    family = Family(client, *await _admin_and_papa(client))
    period = await client.post(
        f"{API}/contribution-periods",
        json={
            "period_month": TODAY.replace(day=1).isoformat(),
            "goal_amount_minor": 2_000_000,
            "pledges": [{"member_id": family.papa_id, "expected_amount_minor": 500_000}],
        },
        headers=family.admin,
    )
    family.period_id = period.json()["id"]
    paid = await client.post(
        f"{API}/contribution-periods/{family.period_id}/contributions",
        json={"amount_minor": 300_000, "paid_on": TODAY.isoformat()},
        headers=family.papa,
    )
    assert paid.status_code == 201
    category = next(
        c for c in await family.get("/categories?kind=expense") if c["name"] == "Comida"
    )
    spent = await client.post(
        f"{API}/household-expenses",
        json={
            "category_id": category["id"], "amount_minor": 80_000, "name": "Mercado",
            "occurred_on": TODAY.isoformat(), "funding": "member",
        },
        headers=family.papa,
    )
    assert spent.status_code == 201
    return family


async def _open_cycle(family: Family) -> dict:
    response = await family.client.post(
        f"{API}/chore-cycles",
        json={
            "starts_on": TODAY.isoformat(),
            "ends_on": (TODAY + timedelta(days=13)).isoformat(),
        },
        headers=family.admin,
    )
    assert response.status_code == 201
    return response.json()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "path",
    [
        "/households/current", "/dashboard", "/categories", "/contribution-periods",
        "/contribution-periods/current", "/household-expenses", "/household-expenses/pot",
        "/chores", "/chore-cycles/current", "/effort-balances", "/loans",
        "/me/transactions", "/me/savings-goals", "/me/debts", "/me/credit-cards",
        "/me/visibility", "/me/hub/access", "/me/hub/notices",
    ],
)
async def test_an_open_session_stops_reading_the_household(family: Family, path: str) -> None:
    await _open_cycle(family)
    before = await family.client.get(f"{API}{path}", headers=family.papa)
    assert before.status_code == 200

    await family.remove_papa()

    after = await family.client.get(f"{API}{path}", headers=family.papa)
    assert after.status_code == 404
    assert after.json()["type"] == "not_found"


@pytest.mark.asyncio
async def test_an_open_session_stops_writing_to_the_household(family: Family) -> None:
    category = (await family.get("/categories?kind=expense"))[0]["id"]
    assignment = (await _open_cycle(family))["assignments"][0]["id"]
    await family.remove_papa()

    day = TODAY.isoformat()
    writes = [
        ("POST", "/me/transactions", {
            "kind": "expense", "category_ids": [category], "amount_minor": 1, "occurred_on": day,
        }),
        ("POST", f"/contribution-periods/{family.period_id}/contributions", {
            "amount_minor": 1, "paid_on": day,
        }),
        ("POST", "/household-expenses", {
            "category_id": category, "amount_minor": 1, "occurred_on": day, "funding": "pot",
        }),
        ("POST", "/categories", {"kind": "expense", "name": "Mascotas"}),
        ("PATCH", "/households/current", {"name": "Otro"}),
        ("POST", f"/chore-assignments/{assignment}/complete", None),
    ]
    for method, path, body in writes:
        response = await family.client.request(
            method, f"{API}{path}", json=body, headers=family.papa
        )
        assert (path, response.status_code) == (path, 404)


@pytest.mark.asyncio
async def test_a_renewed_session_gets_no_further(client: AsyncClient) -> None:
    admin, _, papa_id = await _admin_and_papa(client)
    signed_in = await client.post(
        f"{API}/auth/login",
        json={"email": "papa@example.com", "password": "correct-horse-battery"},
    )
    await client.delete(f"{API}/households/current/members/{papa_id}", headers=admin)

    renewed = await client.post(
        f"{API}/auth/refresh", json={"refresh_token": signed_in.json()["refresh_token"]}
    )
    response = await client.get(
        f"{API}/households/current",
        headers={"Authorization": f"Bearer {renewed.json()['access_token']}"},
    )

    assert response.status_code == 404


@pytest.mark.asyncio
async def test_no_total_changes_and_nothing_is_deleted(family: Family) -> None:
    async def figures() -> dict:
        period = await family.get(f"/contribution-periods/{family.period_id}")
        dashboard = await family.get("/dashboard")
        return {
            "period": {k: v for k, v in period.items() if k != "members"},
            "pot": await family.get("/household-expenses/pot"),
            "expenses": await family.get("/household-expenses"),
            "dashboard": {k: v for k, v in dashboard.items() if k != "members"},
        }

    before = await figures()
    await family.remove_papa()

    assert await figures() == before


@pytest.mark.asyncio
async def test_the_period_still_names_who_paid_into_it(family: Family) -> None:
    await family.remove_papa()

    period = await family.get(f"/contribution-periods/{family.period_id}")

    papa = next((m for m in period["members"] if m["member_id"] == family.papa_id), None)
    assert papa is not None
    assert papa["display_name"] == "Papá"
    assert (papa["contributed_minor"], papa["pledged_minor"]) == (300_000, 500_000)
    assert sum(m["contributed_minor"] for m in period["members"]) == period["collected_minor"]


@pytest.mark.asyncio
async def test_a_period_they_took_no_part_in_leaves_them_out(client: AsyncClient) -> None:
    family = Family(client, *await _admin_and_papa(client))
    await client.post(
        f"{API}/contribution-periods",
        json={"period_month": "2026-09-01", "goal_amount_minor": 1_000},
        headers=family.admin,
    )
    await family.remove_papa()

    period = await family.get("/contribution-periods/current")

    assert [m["display_name"] for m in period["members"]] == ["Daniel"]


@pytest.mark.asyncio
async def test_household_expenses_and_chores_keep_their_name(family: Family) -> None:
    cycle = await _open_cycle(family)
    theirs = [a["id"] for a in cycle["assignments"] if a["member_id"] == family.papa_id]
    assert theirs
    await family.remove_papa()

    expense = (await family.get("/household-expenses"))[0]
    assignments = (await family.get("/chore-cycles/current"))["assignments"]

    assert "Papá" in expense.values()
    assert {a["member_name"] for a in assignments if a["id"] in theirs} == {"Papá"}


@pytest.mark.asyncio
async def test_a_new_draw_leaves_them_out(family: Family) -> None:
    await family.remove_papa()

    cycle = await _open_cycle(family)

    assert cycle["assignments"]
    assert family.papa_id not in {a["member_id"] for a in cycle["assignments"]}
    balances = await family.get("/effort-balances")
    assert family.papa_id not in {m["member_id"] for m in balances["members"]}


@pytest.mark.asyncio
async def test_a_chore_cannot_be_handed_to_them(family: Family) -> None:
    cycle = await _open_cycle(family)
    mine = next(a for a in cycle["assignments"] if a["member_id"] != family.papa_id)
    await family.remove_papa()

    response = await family.client.post(
        f"{API}/chore-assignments/{mine['id']}/reassign",
        json={"member_id": family.papa_id}, headers=family.admin,
    )

    assert response.status_code == 409
    assert response.json()["type"] == "member_inactive"


@pytest.mark.asyncio
async def test_a_new_period_takes_no_pledge_from_them(family: Family) -> None:
    await family.remove_papa()
    closed = await family.client.post(
        f"{API}/contribution-periods/{family.period_id}/close", headers=family.admin
    )
    assert closed.status_code == 200

    response = await family.client.post(
        f"{API}/contribution-periods",
        json={
            "period_month": "2030-01-01", "goal_amount_minor": 1_000,
            "pledges": [{"member_id": family.papa_id, "expected_amount_minor": 1_000}],
        },
        headers=family.admin,
    )

    assert response.status_code == 409
    assert response.json()["type"] == "member_inactive"


@pytest.mark.asyncio
async def test_their_pledge_of_an_open_period_can_stay_but_not_change(family: Family) -> None:
    """Editing someone else's pledge sends the whole set, theirs included."""
    admin_id = await family.admin_id()
    await family.remove_papa()
    path = f"{API}/contribution-periods/{family.period_id}/pledges"

    def pledges(papa: int) -> dict:
        return {"pledges": [
            {"member_id": admin_id, "expected_amount_minor": 700_000},
            {"member_id": family.papa_id, "expected_amount_minor": papa},
        ]}

    kept = await family.client.put(path, json=pledges(500_000), headers=family.admin)
    raised = await family.client.put(path, json=pledges(600_000), headers=family.admin)

    assert kept.status_code == 200
    assert kept.json()["pledged_minor"] == 1_200_000
    assert raised.status_code == 409
    assert raised.json()["type"] == "member_inactive"


@pytest.mark.asyncio
async def test_they_cannot_return_with_a_new_invitation(client: AsyncClient) -> None:
    """How it works today, not a goal: a membership is never taken up again."""
    admin, papa, papa_id = await _admin_and_papa(client)
    await client.delete(f"{API}/households/current/members/{papa_id}", headers=admin)
    invite = await client.post(
        f"{API}/households/current/invites", json={"role_granted": "adult"}, headers=admin
    )

    rejoin = await client.post(
        f"{API}/households/join", json={"code": invite.json()["code"]}, headers=papa
    )
    own = await client.post(f"{API}/households", json={"name": "Mi casa"}, headers=papa)

    assert (rejoin.status_code, rejoin.json()["type"]) == (409, "already_in_household")
    assert (own.status_code, own.json()["type"]) == (409, "already_in_household")


@pytest.mark.asyncio
async def test_only_an_administrator_of_the_household_removes(client: AsyncClient) -> None:
    admin, papa, papa_id = await _admin_and_papa(client)
    admin_id = (await client.get(f"{API}/households/current", headers=admin)).json()[
        "my_member_id"
    ]
    registered = await client.post(
        f"{API}/auth/register",
        json={
            "email": "vecino@example.com", "password": "correct-horse-battery",
            "display_name": "Vecino",
        },
    )
    neighbour = {"Authorization": f"Bearer {registered.json()['access_token']}"}
    await client.post(f"{API}/households", json={"name": "Vecinos"}, headers=neighbour)

    by_member = await client.delete(
        f"{API}/households/current/members/{admin_id}", headers=papa
    )
    by_neighbour = await client.delete(
        f"{API}/households/current/members/{papa_id}", headers=neighbour
    )

    assert (by_member.status_code, by_member.json()["type"]) == (403, "forbidden_role")
    assert by_neighbour.status_code == 404


@pytest.mark.asyncio
async def test_a_guest_changes_nothing_an_administrator_does(client: AsyncClient) -> None:
    admin, papa, papa_id = await _admin_and_papa(client)
    await client.patch(
        f"{API}/households/current/members/{papa_id}", json={"role": "guest"}, headers=admin
    )
    period = await client.post(
        f"{API}/contribution-periods",
        json={"period_month": "2026-09-01", "goal_amount_minor": 1_000}, headers=admin,
    )

    for method, path, body in [
        ("DELETE", f"/households/current/members/{papa_id}", None),
        ("PATCH", "/households/current", {"name": "Otro"}),
        ("PATCH", f"/contribution-periods/{period.json()['id']}", {"goal_amount_minor": 1}),
    ]:
        response = await client.request(method, f"{API}{path}", json=body, headers=papa)
        assert (path, response.status_code) == (path, 403)


async def _lend(family: Family, lender: str, borrower: str):
    return await family.client.post(
        f"{API}/loans",
        json={
            "lender_member_id": lender, "borrower_member_id": borrower,
            "amount_minor": 200_000, "lent_on": TODAY.isoformat(),
        },
        headers=family.admin,
    )


async def _spend_for_papa(family: Family, counts_as_contribution: bool = False):
    category = (await family.get("/categories?kind=expense"))[0]["id"]
    return await family.client.post(
        f"{API}/household-expenses",
        json={
            "category_id": category, "amount_minor": 50_000, "occurred_on": TODAY.isoformat(),
            "funding": "member", "paid_by_member_id": family.papa_id,
            "counts_as_contribution": counts_as_contribution,
        },
        headers=family.admin,
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("papa_lends", [True, False])
async def test_no_new_loan_names_them(family: Family, papa_lends: bool) -> None:
    parties = [await family.admin_id(), family.papa_id]
    if papa_lends:
        parties.reverse()
    assert (await _lend(family, *parties)).status_code == 201
    await family.remove_papa()
    before = (await family.get("/loans"), await family.get("/me/transactions"))

    response = await _lend(family, *parties)

    assert (response.status_code, response.json()["type"]) == (409, "member_inactive")
    assert (await family.get("/loans"), await family.get("/me/transactions")) == before


@pytest.mark.asyncio
@pytest.mark.parametrize("counts_as_contribution", [True, False])
async def test_no_new_household_expense_is_theirs(
    family: Family, counts_as_contribution: bool
) -> None:
    assert (await _spend_for_papa(family, counts_as_contribution)).status_code == 201
    await family.remove_papa()
    period = f"/contribution-periods/{family.period_id}"
    before = (await family.get("/household-expenses"), await family.get(period))

    response = await _spend_for_papa(family, counts_as_contribution)

    assert (response.status_code, response.json()["type"]) == (409, "member_inactive")
    assert (await family.get("/household-expenses"), await family.get(period)) == before


@pytest.mark.asyncio
async def test_the_loan_they_had_is_still_paid_and_cancelled(family: Family) -> None:
    admin_id = await family.admin_id()
    loan = (await _lend(family, admin_id, family.papa_id)).json()["id"]
    await family.remove_papa()

    paid = await family.client.post(
        f"{API}/loans/{loan}/payments",
        json={"amount_minor": 50_000, "paid_on": TODAY.isoformat()}, headers=family.admin,
    )
    listed = (await family.get("/loans"))[0]
    cancelled = await family.client.delete(f"{API}/loans/{loan}", headers=family.admin)

    assert paid.status_code in (200, 201)
    assert (listed["borrower_name"], listed["outstanding_minor"]) == ("Papá", 150_000)
    assert cancelled.status_code == 204


@pytest.mark.asyncio
async def test_the_expense_they_paid_is_still_corrected_and_deleted(family: Family) -> None:
    await family.remove_papa()
    expense = (await family.get("/household-expenses"))[0]
    path = f"{API}/household-expenses/{expense['id']}"

    corrected = await family.client.patch(path, json={"name": "Plaza"}, headers=family.admin)
    listed = (await family.get("/household-expenses"))[0]
    deleted = await family.client.delete(path, headers=family.admin)

    assert corrected.status_code == 200
    assert (listed["name"], listed["paid_by_name"]) == ("Plaza", "Papá")
    assert listed["amount_minor"] == expense["amount_minor"]
    assert deleted.status_code == 204
