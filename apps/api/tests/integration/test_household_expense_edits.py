"""Editing or deleting a household expense moves every row it wrote with it."""

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.contribution import Contribution
from family_api.db.models.household_expense import HouseholdExpense
from family_api.db.models.transaction import Transaction
from family_api.db.models.transaction_category import TransactionCategory

LEDGER = "/api/v1/household-expenses"


class Home:
    """Daniel (admin), Papá and Mamá (adults) and a guest, with September open."""

    def __init__(self, client: AsyncClient) -> None:
        self.client = client
        self.headers: dict[str, dict[str, str]] = {}
        self.categories: dict[str, str] = {}
        self.period_id = ""

    async def _register(self, name: str) -> dict[str, str]:
        registered = await self.client.post(
            "/api/v1/auth/register",
            json={
                "email": f"{name}@example.com", "password": "correct-horse-battery",
                "display_name": name,
            },
        )
        self.headers[name] = {"Authorization": f"Bearer {registered.json()['access_token']}"}
        return self.headers[name]

    async def set_up(self) -> "Home":
        admin = await self._register("daniel")
        await self.client.post("/api/v1/households", json={"name": "Hogar"}, headers=admin)
        for name, role in (("papa", "adult"), ("mama", "adult"), ("visita", "guest")):
            invite = await self.client.post(
                "/api/v1/households/current/invites", json={"role_granted": role}, headers=admin
            )
            await self.client.post(
                "/api/v1/households/join", json={"code": invite.json()["code"]},
                headers=await self._register(name),
            )
        period = await self.client.post(
            "/api/v1/contribution-periods",
            json={"period_month": "2026-09-01", "goal_amount_minor": 2_000_000}, headers=admin,
        )
        self.period_id = period.json()["id"]
        listed = await self.client.get("/api/v1/categories?kind=expense", headers=admin)
        self.categories = {c["name"]: c["id"] for c in listed.json()}
        return self

    async def expense(self, payer: str, **fields: object) -> str:
        created = await self.client.post(
            LEDGER,
            json={
                "category_id": self.categories["Comida"], "amount_minor": 250_000,
                "occurred_on": "2026-09-07", "name": "Mercado", "note": "D1",
                "funding": "member", **fields,
            },
            headers=self.headers[payer],
        )
        assert created.status_code == 201, created.text
        return str(created.json()["id"])

    async def pot_expense(self, amount_minor: int = 250_000) -> str:
        await self.client.post(
            f"/api/v1/contribution-periods/{self.period_id}/contributions",
            json={"amount_minor": 1_000_000, "paid_on": "2026-09-05"},
            headers=self.headers["daniel"],
        )
        return await self.expense("daniel", funding="pot", amount_minor=amount_minor)

    async def figures(self, who: str, period: str) -> tuple[int, dict[str, int]]:
        """(expenses of the month, expenses by category) in who's own finances."""
        overview = await self.client.get(
            f"/api/v1/me/hub/finance-overview?period={period}", headers=self.headers[who]
        )
        body = overview.json()
        return body["summary"]["expenses_minor"], {
            c["name"]: c["amount_minor"] for c in body["categories"]
        }

    async def balance(self) -> int:
        pot = await self.client.get(f"{LEDGER}/pot", headers=self.headers["daniel"])
        return int(pot.json()["balance_minor"])


@pytest.fixture
async def home(client: AsyncClient) -> Home:
    return await Home(client).set_up()


async def test_an_edit_reaches_the_payers_row_and_the_contribution(
    home: Home, db_session: AsyncSession
) -> None:
    expense_id = await home.expense("mama", counts_as_contribution=True)
    before = await home.client.get(
        "/api/v1/contribution-periods/current", headers=home.headers["daniel"]
    )

    edited = await home.client.patch(
        f"{LEDGER}/{expense_id}",
        json={
            "category_id": home.categories["Otros"], "occurred_on": "2026-10-02",
            "name": "Farmacia", "note": "Jarabe",
        },
        headers=home.headers["mama"],
    )

    assert edited.status_code == 200
    body = edited.json()
    assert (body["category_name"], body["occurred_on"]) == ("Otros", "2026-10-02")
    assert (body["name"], body["note"]) == ("Farmacia", "Jarabe")

    ledger = await home.client.get(
        "/api/v1/me/transactions?kind=expense&period=2026-10", headers=home.headers["mama"]
    )
    row = ledger.json()["items"][0]
    assert (row["occurred_on"], row["name"], row["note"]) == ("2026-10-02", "Farmacia", "Jarabe")
    assert [c["name"] for c in row["categories"]] == ["Otros"]

    assert await home.figures("mama", "2026-09") == (0, {})
    assert await home.figures("mama", "2026-10") == (250_000, {"Otros": 250_000})

    contribution = await db_session.scalar(select(Contribution))
    assert contribution is not None
    assert (contribution.paid_on.isoformat(), contribution.note) == ("2026-10-02", "Jarabe")
    assert str(contribution.period_id) == home.period_id
    after = await home.client.get(
        "/api/v1/contribution-periods/current", headers=home.headers["daniel"]
    )
    assert after.json() == before.json()


async def test_the_new_category_can_be_one_the_contribution_already_carried(
    home: Home, db_session: AsyncSession
) -> None:
    expense_id = await home.expense("mama", counts_as_contribution=True)
    contribution = await db_session.scalar(select(Contribution))
    assert contribution is not None
    added = await home.client.patch(
        f"/api/v1/contributions/{contribution.id}",
        json={"category_ids": [home.categories["Otros"]]}, headers=home.headers["mama"],
    )
    assert added.status_code == 200

    edited = await home.client.patch(
        f"{LEDGER}/{expense_id}", json={"category_id": home.categories["Otros"]},
        headers=home.headers["mama"],
    )

    assert edited.status_code == 200
    rows = await db_session.scalars(select(TransactionCategory.category_id))
    assert [str(category_id) for category_id in rows] == [home.categories["Otros"]]


async def test_name_and_note_can_be_cleared(home: Home, db_session: AsyncSession) -> None:
    expense_id = await home.expense("mama", counts_as_contribution=True)

    edited = await home.client.patch(
        f"{LEDGER}/{expense_id}", json={"name": None, "note": None},
        headers=home.headers["mama"],
    )

    assert edited.status_code == 200
    assert (edited.json()["name"], edited.json()["note"]) == (None, None)
    transaction = await db_session.scalar(select(Transaction))
    contribution = await db_session.scalar(select(Contribution))
    assert transaction is not None and contribution is not None
    assert (transaction.name, transaction.note, contribution.note) == (None, None, None)


async def test_what_is_not_sent_stays(home: Home) -> None:
    expense_id = await home.expense("mama")

    edited = await home.client.patch(
        f"{LEDGER}/{expense_id}", json={"note": "Ara"}, headers=home.headers["mama"]
    )

    body = edited.json()
    assert (body["name"], body["note"], body["occurred_on"]) == ("Mercado", "Ara", "2026-09-07")
    assert body["category_name"] == "Comida"


@pytest.mark.parametrize("field", ["occurred_on", "category_id"])
async def test_date_and_category_cannot_be_cleared(home: Home, field: str) -> None:
    expense_id = await home.expense("mama")

    edited = await home.client.patch(
        f"{LEDGER}/{expense_id}", json={field: None}, headers=home.headers["mama"]
    )

    assert edited.status_code == 422


async def test_a_guest_cannot_edit_or_delete(home: Home) -> None:
    pot_id = await home.pot_expense()
    paid_id = await home.expense("mama")

    for expense_id in (pot_id, paid_id):
        path, guest = f"{LEDGER}/{expense_id}", home.headers["visita"]
        for denied in (
            await home.client.patch(path, json={"note": "x"}, headers=guest),
            await home.client.delete(path, headers=guest),
        ):
            assert denied.status_code == 403
            assert denied.json()["type"] == "forbidden_role"


async def test_any_other_member_corrects_the_pot(home: Home) -> None:
    expense_id = await home.pot_expense(amount_minor=400_000)
    assert await home.balance() == 600_000

    edited = await home.client.patch(
        f"{LEDGER}/{expense_id}", json={"name": "Gas"}, headers=home.headers["papa"]
    )
    assert edited.json()["name"] == "Gas"
    assert await home.balance() == 600_000

    deleted = await home.client.delete(f"{LEDGER}/{expense_id}", headers=home.headers["papa"])
    assert deleted.status_code == 204
    assert await home.balance() == 1_000_000


async def test_only_the_payer_or_an_admin_touches_what_someone_paid(home: Home) -> None:
    expense_id = await home.expense("mama")
    path = f"{LEDGER}/{expense_id}"

    papa = home.headers["papa"]
    assert (await home.client.patch(path, json={"note": "x"}, headers=papa)).status_code == 403
    assert (await home.client.delete(path, headers=papa)).status_code == 403

    admin = home.headers["daniel"]
    assert (await home.client.patch(path, json={"note": "x"}, headers=admin)).status_code == 200
    assert (await home.client.delete(path, headers=admin)).status_code == 204


async def test_deleting_one_that_was_a_contribution_leaves_nothing(
    home: Home, db_session: AsyncSession
) -> None:
    expense_id = await home.expense("mama", counts_as_contribution=True)

    deleted = await home.client.delete(f"{LEDGER}/{expense_id}", headers=home.headers["mama"])

    assert deleted.status_code == 204
    for model in (HouseholdExpense, Transaction, Contribution, TransactionCategory):
        assert (await db_session.scalars(select(model))).all() == []


# --- The same three rows, corrected from Aportes ------------------------------


async def _contributed(home: Home) -> str:
    """Mamá pays 250.000 of groceries that count as her contribution."""
    await home.expense("mama", counts_as_contribution=True)
    mine = await home.client.get(
        f"/api/v1/contribution-periods/{home.period_id}/contributions/mine",
        headers=home.headers["mama"],
    )
    assert [c["in_kind"] for c in mine.json()] == [True]
    return f"/api/v1/contributions/{mine.json()[0]['id']}"


async def _collected(home: Home) -> int:
    period = await home.client.get(
        f"/api/v1/contribution-periods/{home.period_id}", headers=home.headers["daniel"]
    )
    return int(period.json()["collected_minor"])


async def _amounts(session: AsyncSession) -> list[int]:
    """What the expense, the movement and the contribution say."""
    session.expire_all()
    return [
        amount
        for model in (HouseholdExpense, Transaction, Contribution)
        for amount in await session.scalars(select(model.amount_minor))
    ]


async def test_correcting_it_from_contributions_reaches_the_three_rows(
    home: Home, db_session: AsyncSession
) -> None:
    path = await _contributed(home)
    pot = await home.balance()

    edited = await home.client.patch(
        path,
        json={"amount_minor": 300_000, "paid_on": "2026-10-02", "note": None},
        headers=home.headers["mama"],
    )

    assert edited.status_code == 200, edited.text
    body = edited.json()
    assert (body["amount_minor"], body["paid_on"], body["note"]) == (300_000, "2026-10-02", None)
    assert body["in_kind"] is True

    assert await _amounts(db_session) == [300_000, 300_000, 300_000]
    expense = (await db_session.scalars(select(HouseholdExpense))).one()
    transaction = (await db_session.scalars(select(Transaction))).one()
    assert expense.occurred_on == transaction.occurred_on
    assert expense.occurred_on.isoformat() == "2026-10-02"
    assert (expense.note, transaction.note) == (None, None)
    assert (expense.name, transaction.name) == ("Mercado", "Mercado")

    assert await _collected(home) == 300_000
    assert await home.balance() == pot
    assert await home.figures("mama", "2026-09") == (0, {})
    assert await home.figures("mama", "2026-10") == (300_000, {"Comida": 300_000})


async def test_from_contributions_only_what_is_sent_changes(
    home: Home, db_session: AsyncSession
) -> None:
    path = await _contributed(home)

    edited = await home.client.patch(
        path, json={"amount_minor": 90_000}, headers=home.headers["mama"]
    )

    assert (edited.json()["paid_on"], edited.json()["note"]) == ("2026-09-07", "D1")
    assert await _amounts(db_session) == [90_000, 90_000, 90_000]


async def test_from_contributions_the_categories_stay(home: Home) -> None:
    path = await _contributed(home)

    edited = await home.client.patch(
        path,
        json={"amount_minor": 90_000, "category_ids": [home.categories["Otros"]]},
        headers=home.headers["mama"],
    )

    assert edited.status_code == 200
    assert await home.figures("mama", "2026-09") == (90_000, {"Comida": 90_000})


async def test_deleting_it_from_contributions_leaves_nothing(
    home: Home, db_session: AsyncSession
) -> None:
    path = await _contributed(home)
    pot = await home.balance()

    deleted = await home.client.delete(path, headers=home.headers["mama"])

    assert deleted.status_code == 204
    for model in (HouseholdExpense, Transaction, Contribution, TransactionCategory):
        assert (await db_session.scalars(select(model))).all() == []
    assert await _collected(home) == 0
    assert await home.balance() == pot
    assert await home.figures("mama", "2026-09") == (0, {})


async def test_a_closed_period_keeps_its_in_kind_contributions(
    home: Home, db_session: AsyncSession
) -> None:
    path = await _contributed(home)
    await home.client.post(
        f"/api/v1/contribution-periods/{home.period_id}/close", headers=home.headers["daniel"]
    )

    for refused in (
        await home.client.patch(path, json={"amount_minor": 1}, headers=home.headers["mama"]),
        await home.client.delete(path, headers=home.headers["mama"]),
    ):
        assert refused.status_code == 409
        assert refused.json()["type"] == "period_closed"
    assert await _amounts(db_session) == [250_000, 250_000, 250_000]


async def test_from_contributions_only_the_payer_or_an_admin(
    home: Home, db_session: AsyncSession
) -> None:
    path = await _contributed(home)

    for other in ("papa", "visita"):
        for refused in (
            await home.client.patch(path, json={"amount_minor": 1}, headers=home.headers[other]),
            await home.client.delete(path, headers=home.headers[other]),
        ):
            assert refused.status_code == 403
            assert refused.json()["type"] == "forbidden_role"
    assert await _amounts(db_session) == [250_000, 250_000, 250_000]

    admin = home.headers["daniel"]
    edited = await home.client.patch(path, json={"amount_minor": 90_000}, headers=admin)
    assert edited.status_code == 200
    assert await _amounts(db_session) == [90_000, 90_000, 90_000]
    assert (await home.client.delete(path, headers=admin)).status_code == 204


async def test_an_ordinary_contribution_is_not_in_kind(home: Home) -> None:
    created = await home.client.post(
        f"/api/v1/contribution-periods/{home.period_id}/contributions",
        json={"amount_minor": 500_000, "paid_on": "2026-09-05"}, headers=home.headers["mama"],
    )
    assert created.json()["in_kind"] is False
    path = f"/api/v1/contributions/{created.json()['id']}"

    edited = await home.client.patch(
        path,
        json={"amount_minor": 400_000, "category_ids": [home.categories["Otros"]]},
        headers=home.headers["mama"],
    )

    assert edited.json()["category_ids"] == [home.categories["Otros"]]
    assert (await _collected(home), await home.balance()) == (400_000, 400_000)
    assert (await home.client.delete(path, headers=home.headers["mama"])).status_code == 204
    assert (await _collected(home), await home.balance()) == (0, 0)


async def test_a_closed_period_keeps_the_expenses_that_counted(
    home: Home, db_session: AsyncSession
) -> None:
    counted = await home.expense("mama", counts_as_contribution=True)
    ordinary = await home.expense("mama", amount_minor=40_000)
    period = f"/api/v1/contribution-periods/{home.period_id}"
    admin = home.headers["daniel"]
    await home.client.post(f"{period}/close", headers=admin)

    path = f"{LEDGER}/{counted}"
    for who in ("mama", "daniel"):
        for refused in (
            await home.client.patch(path, json={"name": "Otro"}, headers=home.headers[who]),
            await home.client.delete(path, headers=home.headers[who]),
        ):
            assert refused.status_code == 409
            assert refused.json()["type"] == "period_closed"
    # Someone who may not touch it learns that, not the state of the period.
    denied = await home.client.delete(path, headers=home.headers["papa"])
    assert denied.status_code == 403
    assert await _collected(home) == 250_000

    # One that never counted is not the period's business.
    gone = await home.client.delete(f"{LEDGER}/{ordinary}", headers=home.headers["mama"])
    assert gone.status_code == 204

    await home.client.post(f"{period}/reopen", headers=admin)
    assert (await home.client.delete(path, headers=home.headers["mama"])).status_code == 204
    assert await _amounts(db_session) == []
