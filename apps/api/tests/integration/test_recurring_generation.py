"""The daily job creates the movements that are due, before it emails the notices.

One database session per rule, as in production.
"""

import asyncio
import logging
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime
from typing import Any
from uuid import UUID

import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from family_api.config import get_settings
from family_api.db.models.budget import CategoryBudget
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.recurring import RecurringRule
from family_api.db.models.seeded import Category
from family_api.db.models.transaction import Transaction
from family_api.db.models.user import User
from family_api.db.session import engine_for, get_session_factory, session_factory_for
from family_api.ids import new_id
from family_api.main import create_app
from family_api.services import budgets as budget_service
from family_api.services import recurring_movements as movement_service
from family_api.services import recurring_rules as rule_service
from family_api.services import transactions as transaction_service
from family_api.services.email import FakeSender, get_email_sender
from family_api.services.households import create_household

from .locks import until_waiting
from .test_credit_card_figures import _at

SECRET = "test-job-secret"
ANA, LUIS = "ana-recurring@example.com", "luis-recurring@example.com"
EMAILS = [ANA, LUIS]

Factory = async_sessionmaker[AsyncSession]


@pytest.fixture(autouse=True)
def _settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "web_base_url", "https://app.example.com")
    monkeypatch.setattr(get_settings(), "notices_job_secret", SECRET)
    _at(monkeypatch, date(2027, 1, 31))


async def _clean(session: AsyncSession) -> None:
    mine = select(HouseholdMember.household_id).join(User).where(User.email.in_(EMAILS))
    households = list(await session.scalars(mine))
    # All of them restrict the deletion of a category.
    for model in (CategoryBudget, Transaction, RecurringRule):
        await session.execute(delete(model).where(model.household_id.in_(households)))
    await session.execute(delete(Household).where(Household.id.in_(households)))
    await session.execute(delete(User).where(User.email.in_(EMAILS)))
    await session.commit()


@pytest_asyncio.fixture
async def factory() -> AsyncIterator[Factory]:
    engine = engine_for(get_settings().test_database_url)
    factory = session_factory_for(engine)
    async with factory() as session:
        await _clean(session)
        for email in EMAILS:
            user = User(
                id=new_id(), email=email, password_hash="x", display_name=email[:3],
                notice_emails_enabled=True,
            )
            session.add(user)
            await session.flush()
            await create_household(session, user, "Hogar")
        await session.commit()
    yield factory
    async with factory() as session:
        await _clean(session)
    await engine.dispose()


async def _member(session: AsyncSession, email: str = ANA) -> HouseholdMember:
    member = await session.scalar(select(HouseholdMember).join(User).where(User.email == email))
    assert member is not None
    return member


async def _rule(
    factory: Factory, starts_on: date, frequency: str = "monthly", email: str = ANA,
    kind: str = "expense", categories: tuple[str, ...] = ("Arriendo", "Comida"), **fields: Any,
) -> UUID:
    async with factory() as session:
        member = await _member(session, email)
        ids = {
            c.name: c.id
            for c in await session.scalars(
                select(Category).where(
                    Category.household_id == member.household_id, Category.kind == kind
                )
            )
        }
        movement = await transaction_service.create_transaction(
            session, member, kind, [ids[name] for name in categories], 900_000, starts_on,
            fields.get("name", "Arriendo"), "Apto 301", True, frequency, "nequi",
        )
        await session.commit()
        assert movement.recurring_rule_id is not None
        return movement.recurring_rule_id


@pytest.fixture
def sender() -> FakeSender:
    return FakeSender()


@pytest.fixture
def app(factory: Factory, sender: FakeSender) -> FastAPI:
    app = create_app()
    app.dependency_overrides[get_session_factory] = lambda: factory
    app.dependency_overrides[get_email_sender] = lambda: sender
    return app


@pytest_asyncio.fixture
async def api(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


async def _run(api: AsyncClient) -> int:
    response = await api.post(
        "/api/v1/internal/notices/send", headers={"X-Job-Secret": SECRET}
    )
    # The web in production reads these three and nothing else.
    if response.status_code == 200:
        assert set(response.json()) == {"sent", "skipped", "failed"}
    return response.status_code


async def _dates(factory: Factory, rule_id: UUID) -> list[date]:
    async with factory() as session:
        rows = await session.scalars(
            select(Transaction.occurred_on)
            .where(Transaction.recurring_rule_id == rule_id)
            .order_by(Transaction.occurred_on)
        )
        return list(rows)


async def _next_on(factory: Factory, rule_id: UUID) -> date | None:
    async with factory() as session:
        return await session.scalar(
            select(RecurringRule.next_on).where(RecurringRule.id == rule_id)
        )


# --- The right dates ------------------------------------------------------


async def test_a_rent_of_the_31st(
    factory: Factory, api: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    rule = await _rule(factory, date(2027, 1, 31))

    for day in (date(2027, 1, 31), date(2027, 2, 27), date(2027, 2, 28), date(2027, 3, 1),
                date(2027, 3, 30), date(2027, 3, 31)):
        _at(monkeypatch, day)
        for _ in range(2):
            assert await _run(api) == 200

    assert await _dates(factory, rule) == [
        date(2027, 1, 31), date(2027, 2, 28), date(2027, 3, 31),
    ]


async def test_a_salary_of_the_15th_every_two_weeks(
    factory: Factory, api: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _at(monkeypatch, date(2027, 1, 15))
    rule = await _rule(
        factory, date(2027, 1, 15), "biweekly", kind="income", categories=("Salario",)
    )

    for day in (date(2027, 1, 30), date(2027, 2, 15), date(2027, 2, 28), date(2027, 3, 15)):
        _at(monkeypatch, day)
        await _run(api)

    assert await _dates(factory, rule) == [
        date(2027, 1, 15), date(2027, 1, 30), date(2027, 2, 15),
        date(2027, 2, 28), date(2027, 3, 15),
    ]


async def test_days_without_the_job_are_made_up_with_their_own_dates(
    factory: Factory, api: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monthly = await _rule(factory, date(2027, 1, 13))
    twice = await _rule(factory, date(2027, 1, 14), "biweekly")
    _at(monkeypatch, date(2027, 2, 12))
    await _run(api)

    _at(monkeypatch, date(2027, 2, 16))
    await _run(api)
    assert (await _dates(factory, monthly))[-1] == date(2027, 2, 13)
    assert (await _dates(factory, twice))[-1] == date(2027, 2, 14)

    # Longer than a period: every one that is missing.
    _at(monkeypatch, date(2027, 4, 1))
    await _run(api)
    assert (await _dates(factory, twice))[-3:] == [
        date(2027, 2, 28), date(2027, 3, 14), date(2027, 3, 29),
    ]
    assert await _next_on(factory, twice) == date(2027, 4, 14)


async def test_the_day_is_the_households(
    factory: Factory, api: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The job runs at 17:00 UTC: the 28th in Bogotá, already the 1st in Auckland."""
    rules = [await _rule(factory, date(2027, 1, 1), email=email) for email in EMAILS]
    async with factory() as session:
        await session.execute(
            update(Household)
            .where(Household.id == (await _member(session, LUIS)).household_id)
            .values(timezone="Pacific/Auckland")
        )
        await session.commit()
    await _run(api)
    _at(monkeypatch, date(2027, 2, 28))
    await _run(api)

    assert [len(await _dates(factory, rule)) for rule in rules] == [2, 3]


# --- What it creates ------------------------------------------------------


async def test_a_created_movement_is_like_its_rule(
    factory: Factory, api: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    rule = await _rule(factory, date(2027, 1, 31))
    async with factory() as session:
        ana = await _member(session)
        home = await session.scalar(
            select(Category).where(
                Category.household_id == ana.household_id, Category.kind == "expense",
                Category.name == "Arriendo",
            )
        )
        assert home is not None
        # One of the app, which nobody archives any more; some already were.
        home.archived_at = datetime.now(UTC)
        await session.commit()

    _at(monkeypatch, date(2027, 2, 28))
    await _run(api)

    async with factory() as session:
        ana = await _member(session)
        created_id = await session.scalar(
            select(Transaction.id).where(
                Transaction.recurring_rule_id == rule,
                Transaction.recurring_on == date(2027, 2, 28),
            )
        )
        assert created_id is not None
        created, categories = await transaction_service.get_own_transaction(
            session, ana, created_id
        )
        assert (
            created.member_id, created.household_id, created.kind, created.amount_minor,
            created.name, created.note, created.payment_method, created.source,
            created.is_recurring, created.frequency, created.occurred_on, created.category_id,
        ) == (
            ana.id, ana.household_id, "expense", 900_000, "Arriendo", "Apto 301", "nequi",
            "manual", True, "monthly", date(2027, 2, 28), home.id,
        )
        assert [name for _, name in categories] == ["Arriendo", "Comida"]


async def test_the_notices_already_count_it(
    factory: Factory, api: AsyncClient, sender: FakeSender, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _rule(factory, date(2027, 1, 31), categories=("Comida",))
    async with factory() as session:
        ana = await _member(session)
        food = await session.scalar(
            select(Category.id).where(
                Category.household_id == ana.household_id, Category.name == "Comida"
            )
        )
        assert food is not None
        await budget_service.set_budget(session, ana, food, 100_000)
        await session.commit()

    _at(monkeypatch, date(2027, 2, 28))
    await _run(api)

    [message] = sender.sent
    assert "Presupuesto de Comida: superaste el límite de este mes." in message.text


async def test_without_email_configured_it_still_creates_them(
    factory: Factory, app: FastAPI, api: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    app.dependency_overrides[get_email_sender] = lambda: None
    rule = await _rule(factory, date(2027, 1, 31))
    _at(monkeypatch, date(2027, 2, 28))

    assert await _run(api) == 503

    assert len(await _dates(factory, rule)) == 2


# --- What it leaves alone -------------------------------------------------


async def test_a_deleted_movement_does_not_come_back(
    factory: Factory, api: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    rule = await _rule(factory, date(2027, 1, 31))
    _at(monkeypatch, date(2027, 2, 28))
    await _run(api)
    async with factory() as session:
        await session.execute(
            delete(Transaction).where(
                Transaction.recurring_rule_id == rule,
                Transaction.recurring_on == date(2027, 2, 28),
            )
        )
        await session.commit()

    await _run(api)
    async with factory() as session:
        ana = await _member(session)
        await rule_service.pause(session, ana, rule)
        await rule_service.resume(session, ana, rule)
        await session.commit()
    await _run(api)

    assert await _dates(factory, rule) == [date(2027, 1, 31)]


async def test_a_date_that_already_has_its_movement_is_not_repeated(
    factory: Factory, api: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    rule = await _rule(factory, date(2027, 1, 31))
    async with factory() as session:
        await rule_service.update(
            session, await _member(session), rule, {"next_on": date(2027, 1, 31)}
        )
        await session.commit()

    await _run(api)

    assert await _dates(factory, rule) == [date(2027, 1, 31)]
    assert await _next_on(factory, rule) == date(2027, 2, 28)


@pytest.mark.parametrize("who", ["paused", "inactive"])
async def test_neither_a_paused_rule_nor_an_inactive_member_creates(
    factory: Factory, api: AsyncClient, monkeypatch: pytest.MonkeyPatch, who: str
) -> None:
    rule = await _rule(factory, date(2027, 1, 31))
    others = await _rule(factory, date(2027, 1, 31), email=LUIS)
    async with factory() as session:
        ana = await _member(session)
        if who == "paused":
            await rule_service.pause(session, ana, rule)
        else:
            ana.status = "inactive"
        await session.commit()

    _at(monkeypatch, date(2027, 4, 30))
    await _run(api)

    assert len(await _dates(factory, rule)) == 1
    assert len(await _dates(factory, others)) == 4


# --- Never twice, never lost ----------------------------------------------


async def test_two_runs_at_once_create_one(
    factory: Factory, api: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    rule = await _rule(factory, date(2027, 1, 31))
    _at(monkeypatch, date(2027, 3, 31))
    async with factory() as holder:
        await holder.execute(
            select(RecurringRule.id).where(RecurringRule.id == rule).with_for_update()
        )
        runs = [asyncio.create_task(_run(api)) for _ in range(2)]
        await until_waiting(factory, 2)
        await holder.commit()

    assert await asyncio.gather(*runs) == [200, 200]
    assert await _dates(factory, rule) == [
        date(2027, 1, 31), date(2027, 2, 28), date(2027, 3, 31),
    ]


async def test_a_rule_deleted_while_the_job_waits_creates_nothing(
    factory: Factory, api: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    rule = await _rule(factory, date(2027, 1, 31))
    _at(monkeypatch, date(2027, 2, 28))
    async with factory() as holder:
        await rule_service.remove(holder, await _member(holder), rule)
        run = asyncio.create_task(_run(api))
        await until_waiting(factory, 1)
        await holder.commit()

    assert await run == 200
    async with factory() as session:
        ana = await _member(session)
        rows = await session.scalars(select(Transaction).where(Transaction.member_id == ana.id))
        assert len(list(rows)) == 1


async def test_one_that_fails_stops_neither_the_others_nor_the_emails(
    factory: Factory, api: AsyncClient, monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.INFO, logger="family_api")
    broken = await _rule(factory, date(2027, 1, 30), name="Secreto")
    fine = await _rule(factory, date(2027, 1, 31), email=LUIS)
    working = movement_service._add_movement

    async def add(session: AsyncSession, rule: RecurringRule, *rest: Any) -> Any:
        created = await working(session, rule, *rest)
        if rule.id == broken:
            raise RuntimeError("no se pudo guardar Secreto por 900000")
        return created

    monkeypatch.setattr(movement_service, "_add_movement", add)
    _at(monkeypatch, date(2027, 2, 28))

    assert await _run(api) == 200

    assert len(await _dates(factory, fine)) == 2
    # Nothing by halves: it stays due for the next run.
    assert len(await _dates(factory, broken)) == 1
    assert await _next_on(factory, broken) == date(2027, 2, 28)
    assert "Recurring movements: 1 created, 1 rules failed" in caplog.text
    assert "RuntimeError" in caplog.text
    for private in ("Secreto", "900000", str(broken), "example.com"):
        assert private not in caplog.text

    monkeypatch.setattr(movement_service, "_add_movement", working)
    await _run(api)
    assert len(await _dates(factory, broken)) == 2


async def test_when_the_rules_cannot_be_read_the_emails_still_go(
    factory: Factory, api: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def down(*_: Any) -> Any:
        raise RuntimeError

    monkeypatch.setattr(movement_service, "_due_rules", down)

    assert await _run(api) == 200
