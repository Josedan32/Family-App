from datetime import date
from decimal import Decimal
from uuid import UUID

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.budget import CategoryBudget
from family_api.db.models.credit_card import CreditCard
from family_api.db.models.household import HouseholdMember
from family_api.db.models.seeded import Category
from family_api.db.models.user import User
from family_api.ids import new_id
from family_api.services import budgets as budget_service
from family_api.services import credit_cards as credit_card_service
from family_api.services import transactions as transaction_service
from family_api.services.budgets import BudgetFigures
from family_api.services.households import create_household

from .test_dashboard import _household
from .test_personal_hub_access import set_hub_access

START, END = date(2026, 9, 1), date(2026, 9, 30)


@pytest_asyncio.fixture
async def member(db_session: AsyncSession, make_user) -> HouseholdMember:
    user = await make_user()
    _, member = await create_household(db_session, user, "Hogar")
    await db_session.flush()
    return member


async def _category(session: AsyncSession, member: HouseholdMember, name: str) -> UUID:
    found = await session.scalar(
        select(Category.id).where(
            Category.household_id == member.household_id,
            Category.kind == "expense",
            Category.name == name,
        )
    )
    assert found is not None
    return found


async def _card(session: AsyncSession, member: HouseholdMember) -> CreditCard:
    return await credit_card_service.create_card(
        session, member, "Visa", "Bancolombia", 5_000_000,
        Decimal("2.5"), Decimal("5"), None, 15, 15,
    )


async def _buy(
    session: AsyncSession, member: HouseholdMember, card: CreditCard,
    category_id: UUID | None, amount: int, on: date = date(2026, 9, 10),
) -> None:
    await credit_card_service.add_purchase(
        session, member, card.id, "Compra", category_id, amount, on, None, None, None
    )


async def _spend(
    session: AsyncSession, member: HouseholdMember, category_ids: list[UUID], amount: int,
    on: date = date(2026, 9, 5),
) -> None:
    await transaction_service.create_transaction(
        session, member, "expense", category_ids, amount, on
    )


async def _line(session: AsyncSession, member: HouseholdMember, name: str) -> BudgetFigures:
    lines, _ = await budget_service.budget_figures(session, member, START, END)
    return next(line for line in lines if line.name == name)


@pytest.mark.asyncio
async def test_an_expense_counts_once_under_its_first_category(db_session, member) -> None:
    comida = await _category(db_session, member, "Comida")
    transporte = await _category(db_session, member, "Transporte")
    await _spend(db_session, member, [comida, transporte], 60_000)

    assert (await _line(db_session, member, "Comida")).spent_minor == 60_000
    assert (await _line(db_session, member, "Transporte")).spent_minor == 0


@pytest.mark.asyncio
async def test_a_card_purchase_counts_in_full_on_its_date(db_session, member) -> None:
    comida = await _category(db_session, member, "Comida")
    await budget_service.set_budget(db_session, member, comida, 100_000)
    await _spend(db_session, member, [comida], 60_000)
    card = await _card(db_session, member)
    # Three installments of 30_000: the whole 90_000 counts now, not a third.
    await credit_card_service.add_purchase(
        db_session, member, card.id, "Mercado", comida, 90_000, date(2026, 9, 10),
        3, 30_000, date(2026, 10, 10),
    )

    assert await _line(db_session, member, "Comida") == BudgetFigures(
        category_id=comida, name="Comida", limit_minor=100_000,
        spent_minor=150_000, card_spent_minor=90_000,
        used_bp=15_000, exceeded=True, over_minor=50_000,
    )


@pytest.mark.asyncio
async def test_debt_the_card_had_and_advances_are_not_spending(db_session, member) -> None:
    comida = await _category(db_session, member, "Comida")
    card = await _card(db_session, member)
    for kind in ("purchase", "charge", "opening", "advance"):
        await credit_card_service.add_purchase(
            db_session, member, card.id, "Compra", comida, 10_000, date(2026, 9, 10),
            None, None, None, kind=kind,
        )

    line = await _line(db_session, member, "Comida")
    assert line.card_spent_minor == 20_000


@pytest.mark.asyncio
async def test_a_cancelled_cards_purchases_still_count(db_session, member) -> None:
    comida = await _category(db_session, member, "Comida")
    card = await _card(db_session, member)
    await _buy(db_session, member, card, comida, 90_000)
    await db_session.execute(
        update(CreditCard).where(CreditCard.id == card.id).values(status="cancelled")
    )

    assert (await _line(db_session, member, "Comida")).spent_minor == 90_000


@pytest.mark.asyncio
async def test_uncategorized_purchases_are_reported_apart(db_session, member) -> None:
    card = await _card(db_session, member)
    await _buy(db_session, member, card, None, 20_000)

    lines, uncategorized = await budget_service.budget_figures(db_session, member, START, END)

    assert uncategorized == 20_000
    assert all(line.spent_minor == 0 for line in lines)


@pytest.mark.asyncio
async def test_spending_exactly_the_limit_is_not_exceeding_it(db_session, member) -> None:
    comida = await _category(db_session, member, "Comida")
    await budget_service.set_budget(db_session, member, comida, 100_000)
    await _spend(db_session, member, [comida], 100_000)

    line = await _line(db_session, member, "Comida")
    assert (line.used_bp, line.exceeded, line.over_minor) == (10_000, False, 0)


@pytest.mark.asyncio
async def test_other_months_do_not_count(db_session, member) -> None:
    comida = await _category(db_session, member, "Comida")
    card = await _card(db_session, member)
    for day in (date(2026, 8, 31), date(2026, 10, 1)):
        await _buy(db_session, member, card, comida, 10_000, day)
        await _spend(db_session, member, [comida], 10_000, day)

    assert (await _line(db_session, member, "Comida")).spent_minor == 0


@pytest.mark.asyncio
async def test_another_members_spending_does_not_count(db_session, member, make_user) -> None:
    user = await make_user(email="papa@example.com")
    papa = HouseholdMember(
        id=new_id(), household_id=member.household_id, user_id=user.id,
        role="adult", status="active",
    )
    db_session.add(papa)
    await db_session.flush()
    comida = await _category(db_session, member, "Comida")
    await budget_service.set_budget(db_session, papa, comida, 1_000)
    await _spend(db_session, papa, [comida], 40_000)
    await _buy(db_session, papa, await _card(db_session, papa), comida, 40_000)

    line = await _line(db_session, member, "Comida")
    assert (line.spent_minor, line.limit_minor) == (0, None)


@pytest.mark.asyncio
async def test_lines_put_limits_first_then_spending_then_name(db_session, member) -> None:
    ids = {n: await _category(db_session, member, n) for n in ("Comida", "Transporte", "Salud")}
    await budget_service.set_budget(db_session, member, ids["Transporte"], 500_000)
    await _spend(db_session, member, [ids["Comida"]], 10_000)
    await _spend(db_session, member, [ids["Salud"]], 90_000)

    lines, _ = await budget_service.budget_figures(db_session, member, START, END)

    assert [line.name for line in lines[:3]] == ["Transporte", "Salud", "Comida"]
    rest = [line.name for line in lines[3:]]
    assert rest == sorted(rest, key=str.casefold)


@pytest.mark.asyncio
@pytest.mark.parametrize("limit", [None, 100_000])
async def test_an_archived_category_is_listed_only_with_a_limit(
    db_session, member, limit
) -> None:
    comida = await _category(db_session, member, "Comida")
    if limit:
        await budget_service.set_budget(db_session, member, comida, limit)
    await db_session.execute(
        update(Category).where(Category.id == comida).values(archived_at=func.now())
    )

    lines, _ = await budget_service.budget_figures(db_session, member, START, END)

    assert [line.limit_minor for line in lines if line.name == "Comida"] == (
        [limit] if limit else []
    )


async def _open_hub(client: AsyncClient, session: AsyncSession) -> dict[str, str]:
    admin, _, _ = await _household(client)
    await session.execute(
        update(User).where(User.email == "daniel@example.com").values(personal_hub_enabled=True)
    )
    return admin


async def _category_id(client: AsyncClient, headers: dict, kind: str, name: str) -> str:
    listed = await client.get(f"/api/v1/categories?kind={kind}", headers=headers)
    return next(c["id"] for c in listed.json() if c["name"] == name)


@pytest.mark.asyncio
async def test_setting_a_limit_twice_replaces_it(client, db_session) -> None:
    headers = await _open_hub(client, db_session)
    url = f"/api/v1/me/hub/budgets/{await _category_id(client, headers, 'expense', 'Comida')}"

    first = await client.put(url, json={"amount_minor": 100_000}, headers=headers)
    second = await client.put(url, json={"amount_minor": 250_000}, headers=headers)

    assert (first.status_code, second.status_code) == (200, 200)
    assert second.json()["amount_minor"] == 250_000
    stored = (await db_session.scalars(select(CategoryBudget.amount_minor))).all()
    assert stored == [250_000]


@pytest.mark.asyncio
async def test_removing_a_limit_is_idempotent(client, db_session) -> None:
    headers = await _open_hub(client, db_session)
    url = f"/api/v1/me/hub/budgets/{await _category_id(client, headers, 'expense', 'Comida')}"
    await client.put(url, json={"amount_minor": 100_000}, headers=headers)

    assert (await client.delete(url, headers=headers)).status_code == 204
    assert (await client.delete(url, headers=headers)).status_code == 204
    assert await db_session.scalar(select(func.count()).select_from(CategoryBudget)) == 0


@pytest.mark.asyncio
async def test_a_limit_needs_a_positive_amount_and_an_expense_category(
    client, db_session
) -> None:
    headers = await _open_hub(client, db_session)
    comida = await _category_id(client, headers, "expense", "Comida")
    salario = await _category_id(client, headers, "income", "Salario")

    zero = await client.put(
        f"/api/v1/me/hub/budgets/{comida}", json={"amount_minor": 0}, headers=headers
    )
    income = await client.put(
        f"/api/v1/me/hub/budgets/{salario}", json={"amount_minor": 1}, headers=headers
    )
    assert (zero.status_code, income.status_code) == (422, 422)


@pytest.mark.asyncio
async def test_another_households_category_is_not_found(client, db_session, make_user) -> None:
    headers = await _open_hub(client, db_session)
    stranger = await make_user(email="stranger@example.com")
    _, other = await create_household(db_session, stranger, "Otro")
    await db_session.flush()
    foreign = await _category(db_session, other, "Comida")

    response = await client.put(
        f"/api/v1/me/hub/budgets/{foreign}", json={"amount_minor": 1}, headers=headers
    )
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_budgets_do_not_exist_without_access(client, db_session) -> None:
    admin, _, _ = await _household(client)
    await set_hub_access(db_session, "daniel@example.com", False)
    url = f"/api/v1/me/hub/budgets/{await _category_id(client, admin, 'expense', 'Comida')}"

    put = await client.put(url, json={"amount_minor": 1}, headers=admin)
    delete = await client.delete(url, headers=admin)
    assert (put.status_code, delete.status_code) == (404, 404)
