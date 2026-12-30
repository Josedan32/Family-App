"""Due dates and budgets worth a warning, worked out on every read.

The card is the one of test_credit_card_figures: 1.000.000 billed on
15 December 2025, to be paid by the 30th.
"""

from datetime import UTC, date, datetime
from uuid import UUID

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.credit_card import CreditCard
from family_api.db.models.debt import Debt
from family_api.db.models.household import HouseholdMember
from family_api.db.models.notice import NoticeLog
from family_api.services import budgets as budget_service
from family_api.services import credit_cards as cards
from family_api.services import debts as debt_service
from family_api.services import notices as notice_service
from family_api.services.households import create_household
from family_api.services.notices import Notice

from .test_budgets import _category, _spend
from .test_credit_card_figures import _at, _billed_card
from .test_dashboard import _household

NOTICES = "/api/v1/me/hub/notices"
DUE = date(2025, 12, 30)


async def _notices(session: AsyncSession, member: HouseholdMember) -> list[Notice]:
    return await notice_service.current_notices(session, member)


@pytest_asyncio.fixture
async def member(db_session: AsyncSession, make_user) -> HouseholdMember:
    _, member = await create_household(db_session, await make_user(), "Hogar")
    await db_session.flush()
    return member


# --- Cards ---------------------------------------------------------------


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("today", "expected"),
    [
        (date(2025, 12, 24), None),
        (date(2025, 12, 25), ("soon", 5)),
        (date(2025, 12, 30), ("soon", 0)),
        (date(2025, 12, 31), ("overdue", -1)),
    ],
    ids=["six-days", "five-days", "due-today", "day-after"],
)
async def test_a_card_warns_from_five_days_before(
    db_session, make_user, monkeypatch, today: date, expected: tuple[str, int] | None
) -> None:
    member, card = await _billed_card(db_session, make_user)
    _at(monkeypatch, today)

    found = await _notices(db_session, member)

    if expected is None:
        assert found == []
        return
    [notice] = found
    assert (notice.state, notice.days_left) == expected
    assert (notice.kind, notice.subject_id, notice.name, notice.due_on) == (
        "card_payment", card.id, "Principal", DUE,
    )
    assert notice.key == f"card_payment:{card.id}:2025-12-30"


@pytest.mark.asyncio
async def test_paying_the_minimum_clears_the_card_before_the_next_cutoff(
    db_session, make_user, monkeypatch
) -> None:
    member, card = await _billed_card(db_session, make_user)
    _at(monkeypatch, date(2025, 12, 26))
    minimum = (
        await cards.card_figures(db_session, card, date(2025, 12, 26))
    ).balance.remaining_minimum_minor

    await cards.add_payment(
        db_session, member, card.id, minimum - 1, date(2025, 12, 26), None
    )
    assert len(await _notices(db_session, member)) == 1

    await cards.add_payment(db_session, member, card.id, 1, date(2025, 12, 26), None)
    assert await _notices(db_session, member) == []


@pytest.mark.asyncio
async def test_the_banks_own_figures_come_first(db_session, make_user, monkeypatch) -> None:
    member, card = await _billed_card(db_session, make_user)
    _at(monkeypatch, date(2025, 12, 23))
    statement = await cards.latest_statement(db_session, card.id)
    await cards.confirm_bank_figures(
        db_session, member, card.id, statement.id, 40_000, 1_000_000, date(2025, 12, 28)
    )

    [notice] = await _notices(db_session, member)
    assert (notice.due_on, notice.days_left) == (date(2025, 12, 28), 5)

    await cards.add_payment(db_session, member, card.id, 40_000, date(2025, 12, 23), None)
    assert await _notices(db_session, member) == []


@pytest.mark.asyncio
async def test_a_statement_nobody_has_opened_yet_still_warns(
    db_session, make_user, monkeypatch
) -> None:
    """January closes while nobody looks at the card."""
    member, _ = await _billed_card(db_session, make_user)
    _at(monkeypatch, date(2026, 1, 28))

    [notice] = await _notices(db_session, member)

    assert notice.due_on == date(2026, 1, 30)


@pytest.mark.asyncio
async def test_a_cancelled_card_does_not_warn(db_session, make_user, monkeypatch) -> None:
    member, card = await _billed_card(db_session, make_user)
    await db_session.execute(
        update(CreditCard).where(CreditCard.id == card.id).values(status="cancelled")
    )
    _at(monkeypatch, date(2025, 12, 29))

    assert await _notices(db_session, member) == []


# --- Debts ---------------------------------------------------------------


async def _debt(session: AsyncSession, member: HouseholdMember, **fields) -> Debt:
    debt = await debt_service.create_debt(
        session, member, fields.pop("name", "Moto"), "bank", "Banco", 300_000, None,
        fields.pop("due_day", 20), **fields,
    )
    await session.execute(
        update(Debt).where(Debt.id == debt.id).values(
            created_at=datetime(2025, 11, 1, 17, tzinfo=UTC)
        )
    )
    await session.refresh(debt)
    return debt


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("today", "state"),
    [
        (date(2025, 12, 14), None),
        (date(2025, 12, 15), "soon"),
        (date(2025, 12, 20), "soon"),
        (date(2025, 12, 21), "overdue"),
    ],
)
async def test_a_debt_warns_as_its_standing_says(
    db_session, member, monkeypatch, today: date, state: str | None
) -> None:
    debt = await _debt(db_session, member)
    _at(monkeypatch, today)

    found = await _notices(db_session, member)

    assert [(n.key, n.state) for n in found] == (
        [(f"debt_installment:{debt.id}:2025-12-20", state)] if state else []
    )


@pytest.mark.asyncio
async def test_a_debt_paid_this_month_or_in_full_does_not_warn(
    db_session, member, monkeypatch
) -> None:
    monthly = await _debt(db_session, member, name="Moto")
    settled = await _debt(db_session, member, name="Nevera")
    today = date(2025, 12, 18)
    _at(monkeypatch, today)
    assert len(await _notices(db_session, member)) == 2

    await debt_service.add_payment(db_session, member, monthly.id, 50_000, today, None)
    await debt_service.add_payment(db_session, member, settled.id, 300_000, today, None)

    assert await _notices(db_session, member) == []


@pytest.mark.asyncio
async def test_a_cancelled_debt_does_not_warn(db_session, member, monkeypatch) -> None:
    debt = await _debt(db_session, member)
    await db_session.execute(
        update(Debt).where(Debt.id == debt.id).values(status="cancelled")
    )
    _at(monkeypatch, date(2025, 12, 18))

    assert await _notices(db_session, member) == []


# --- Budgets -------------------------------------------------------------


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("spent", "state"),
    [(79_999, None), (80_000, "near"), (100_000, "near"), (100_001, "exceeded")],
)
async def test_a_budget_warns_from_eighty_percent(
    db_session, member, monkeypatch, spent: int, state: str | None
) -> None:
    comida = await _category(db_session, member, "Comida")
    await budget_service.set_budget(db_session, member, comida, 100_000)
    await _spend(db_session, member, [comida], spent, date(2025, 12, 3))
    _at(monkeypatch, date(2025, 12, 10))

    found = await _notices(db_session, member)

    assert [(n.key, n.state, n.due_on) for n in found] == (
        [(f"budget_{state}:{comida}:2025-12", state, None)] if state else []
    )


@pytest.mark.asyncio
async def test_a_budget_starts_over_each_month(db_session, member, monkeypatch) -> None:
    comida = await _category(db_session, member, "Comida")
    await budget_service.set_budget(db_session, member, comida, 100_000)
    await _spend(db_session, member, [comida], 200_000, date(2025, 12, 31))
    _at(monkeypatch, date(2026, 1, 1))

    assert await _notices(db_session, member) == []


@pytest.mark.asyncio
async def test_the_most_urgent_comes_first(db_session, make_user, monkeypatch) -> None:
    member, _ = await _billed_card(db_session, make_user)
    await _debt(db_session, member, due_day=27)
    near = await _category(db_session, member, "Comida")
    over = await _category(db_session, member, "Transporte")
    for category in (near, over):
        await budget_service.set_budget(db_session, member, category, 100_000)
    await _spend(db_session, member, [near], 90_000, date(2025, 12, 3))
    await _spend(db_session, member, [over], 110_000, date(2025, 12, 3))
    _at(monkeypatch, date(2025, 12, 28))

    found = await _notices(db_session, member)

    assert [(n.kind, n.state) for n in found] == [
        ("debt_installment", "overdue"),
        ("card_payment", "soon"),
        ("budget", "exceeded"),
        ("budget", "near"),
    ]


# --- Endpoints -----------------------------------------------------------


async def _member_of(session: AsyncSession, headers: dict, client: AsyncClient):
    me = await client.get("/api/v1/auth/me", headers=headers)
    member = await session.scalar(
        select(HouseholdMember).where(HouseholdMember.user_id == UUID(me.json()["id"]))
    )
    assert member is not None
    return member


async def _keys(client: AsyncClient, headers: dict) -> list[str]:
    response = await client.get(NOTICES, headers=headers)
    assert response.status_code == 200
    return [notice["key"] for notice in response.json()["notices"]]


async def _dismiss(client: AsyncClient, headers: dict, key: str) -> tuple[int, str | None]:
    response = await client.post(f"{NOTICES}/dismiss", json={"key": key}, headers=headers)
    slug = response.json()["type"] if response.status_code != 204 else None
    return response.status_code, slug


@pytest.mark.asyncio
async def test_members_never_see_each_others_notices(client, db_session, monkeypatch) -> None:
    """Daniel is the household's admin: that changes nothing."""
    daniel, papa, _ = await _household(client)
    his = await _debt(db_session, await _member_of(db_session, papa, client))
    hers = await _debt(db_session, await _member_of(db_session, daniel, client))
    _at(monkeypatch, date(2025, 12, 18))

    assert await _keys(client, daniel) == [f"debt_installment:{hers.id}:2025-12-20"]
    assert await _keys(client, papa) == [f"debt_installment:{his.id}:2025-12-20"]
    foreign = await _dismiss(client, daniel, f"debt_installment:{his.id}:2025-12-20")
    assert foreign == (404, "not_found")
    assert len(await _keys(client, papa)) == 1


@pytest.mark.asyncio
async def test_a_notice_carries_no_amount(client, db_session, monkeypatch) -> None:
    daniel, _, _ = await _household(client)
    await _debt(db_session, await _member_of(db_session, daniel, client))
    _at(monkeypatch, date(2025, 12, 18))

    [notice] = (await client.get(NOTICES, headers=daniel)).json()["notices"]

    assert set(notice) == {
        "key", "kind", "state", "subject_id", "name", "due_on", "days_left", "can_dismiss",
    }


@pytest.mark.asyncio
async def test_a_dismissed_notice_stays_away_until_it_is_overdue(
    client, db_session, monkeypatch
) -> None:
    daniel, _, _ = await _household(client)
    await _debt(db_session, await _member_of(db_session, daniel, client))
    _at(monkeypatch, date(2025, 12, 18))
    [key] = await _keys(client, daniel)

    assert await _dismiss(client, daniel, key) == (204, None)
    assert await _dismiss(client, daniel, key) == (204, None)
    assert await _keys(client, daniel) == []
    assert await db_session.scalar(select(func.count()).select_from(NoticeLog)) == 1

    _at(monkeypatch, date(2025, 12, 21))
    assert await _keys(client, daniel) == [key]
    assert await _dismiss(client, daniel, key) == (409, "notice_overdue")
    assert await _keys(client, daniel) == [key]


@pytest.mark.asyncio
async def test_repeating_a_dismissal_after_paying_does_not_fail(
    client, db_session, monkeypatch
) -> None:
    daniel, _, _ = await _household(client)
    member = await _member_of(db_session, daniel, client)
    debt = await _debt(db_session, member)
    _at(monkeypatch, date(2025, 12, 18))
    [key] = await _keys(client, daniel)
    await _dismiss(client, daniel, key)
    await debt_service.add_payment(
        db_session, member, debt.id, 50_000, date(2025, 12, 18), None
    )

    assert await _dismiss(client, daniel, key) == (204, None)


@pytest.mark.asyncio
async def test_an_invented_key_is_not_stored(client, db_session) -> None:
    daniel, _, _ = await _household(client)

    assert await _dismiss(client, daniel, "anything") == (404, "not_found")
    assert await db_session.scalar(select(func.count()).select_from(NoticeLog)) == 0


@pytest.mark.asyncio
async def test_dismissing_near_the_limit_does_not_hide_going_over(
    client, db_session, monkeypatch
) -> None:
    daniel, _, _ = await _household(client)
    member = await _member_of(db_session, daniel, client)
    comida = await _category(db_session, member, "Comida")
    await budget_service.set_budget(db_session, member, comida, 100_000)
    await _spend(db_session, member, [comida], 90_000, date(2025, 12, 3))
    _at(monkeypatch, date(2025, 12, 10))
    [near] = await _keys(client, daniel)
    await _dismiss(client, daniel, near)

    await _spend(db_session, member, [comida], 20_000, date(2025, 12, 4))

    assert await _keys(client, daniel) == [f"budget_exceeded:{comida}:2025-12"]


@pytest.mark.asyncio
async def test_emails_start_off_and_each_person_decides(client) -> None:
    daniel, papa, _ = await _household(client)
    url = f"{NOTICES}/settings"
    assert (await client.get(url, headers=daniel)).json() == {"emails_enabled": False}

    saved = await client.put(url, json={"emails_enabled": True}, headers=daniel)

    assert (saved.status_code, saved.json()) == (200, {"emails_enabled": True})
    assert (await client.get(url, headers=daniel)).json() == {"emails_enabled": True}
    assert (await client.get(url, headers=papa)).json() == {"emails_enabled": False}
