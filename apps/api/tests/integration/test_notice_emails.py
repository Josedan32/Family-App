"""The daily email, with one database session per person, as in production.

Two people with a debt due on 20 December 2025. Email goes to a fake sender.
"""

import asyncio
import logging
import re
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime
from typing import Any
from uuid import UUID

import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import delete, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from family_api.config import get_settings
from family_api.db.models.budget import CategoryBudget
from family_api.db.models.debt import Debt
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.notice import NoticeLog
from family_api.db.models.transaction import Transaction
from family_api.db.models.user import User
from family_api.db.session import engine_for, get_session_factory, session_factory_for
from family_api.ids import new_id
from family_api.main import create_app
from family_api.services import budgets as budget_service
from family_api.services import debts as debt_service
from family_api.services import notice_emails
from family_api.services.email import EmailMessage, FakeSender, get_email_sender
from family_api.services.households import create_household

from .test_budgets import _category, _spend
from .test_credit_card_figures import _at

SEND = "/api/v1/internal/notices/send"
SECRET = "test-job-secret"
WEB = "https://app.example.com"
ANA, LUIS = "ana-notices@example.com", "luis-notices@example.com"
EMAILS = [ANA, LUIS]

Factory = async_sessionmaker[AsyncSession]
WAITING = text(
    "SELECT count(*) FROM pg_stat_activity"
    " WHERE datname = current_database() AND wait_event_type = 'Lock'"
)


class FlakySender(FakeSender):
    """Refuses the addresses in `down`, as Resend would."""

    def __init__(self) -> None:
        super().__init__()
        self.down: set[str] = set()
        self.attempts: list[EmailMessage] = []

    async def send(self, message: EmailMessage) -> bool:
        self.attempts.append(message)
        return message.to not in self.down and await super().send(message)


@pytest.fixture(autouse=True)
def _settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "web_base_url", WEB)
    monkeypatch.setattr(get_settings(), "notices_job_secret", SECRET)
    _at(monkeypatch, date(2025, 12, 15))


async def _clean(session: AsyncSession) -> None:
    mine = select(HouseholdMember.household_id).join(User).where(User.email.in_(EMAILS))
    households = list(await session.scalars(mine))
    # Both restrict the deletion of a category.
    for model in (CategoryBudget, Transaction):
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
            _, member = await create_household(session, user, "Hogar")
            await _add_debt(session, member, "Moto", 20)
        await session.commit()
    yield factory
    async with factory() as session:
        await _clean(session)
    await engine.dispose()


async def _add_debt(
    session: AsyncSession, member: HouseholdMember, name: str, due_day: int
) -> Debt:
    debt = await debt_service.create_debt(
        session, member, name, "bank", "Banco", 1_234_567, None, due_day
    )
    await session.execute(
        update(Debt).where(Debt.id == debt.id).values(
            created_at=datetime(2025, 11, 1, 17, tzinfo=UTC)
        )
    )
    return debt


async def _member(session: AsyncSession, email: str = ANA) -> HouseholdMember:
    member = await session.scalar(select(HouseholdMember).join(User).where(User.email == email))
    assert member is not None
    return member


async def _set_user(factory: Factory, email: str, **values: Any) -> None:
    async with factory() as session:
        await session.execute(update(User).where(User.email == email).values(**values))
        await session.commit()


@pytest_asyncio.fixture
async def only_ana(factory: Factory) -> None:
    await _set_user(factory, LUIS, notice_emails_enabled=False)


async def _logged(factory: Factory, email: str = ANA) -> list[tuple[str, str]]:
    async with factory() as session:
        rows = await session.execute(
            select(NoticeLog.notice_key, NoticeLog.stage)
            .where(NoticeLog.member_id == (await _member(session, email)).id)
            .order_by(NoticeLog.created_at, NoticeLog.notice_key)
        )
        return [(key.split(":")[0], stage) for key, stage in rows]


@pytest.fixture
def sender() -> FlakySender:
    return FlakySender()


@pytest.fixture
def app(factory: Factory, sender: FlakySender) -> FastAPI:
    app = create_app()
    app.dependency_overrides[get_session_factory] = lambda: factory
    app.dependency_overrides[get_email_sender] = lambda: sender
    return app


@pytest_asyncio.fixture
async def api(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


async def _run(api: AsyncClient) -> Response:
    return await api.post(SEND, headers={"X-Job-Secret": SECRET})


async def _counts(api: AsyncClient) -> tuple[int, int, int]:
    response = await _run(api)
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"sent", "skipped", "failed"}
    return body["sent"], body["skipped"], body["failed"]


# --- Who may start it -----------------------------------------------------


async def test_without_the_right_secret_nothing_is_sent(
    api: AsyncClient, sender: FlakySender, monkeypatch: pytest.MonkeyPatch
) -> None:
    unknown_route = await api.post("/api/v1/internal/nothing-here")
    refused = [
        await api.post(SEND),
        await api.post(SEND, headers={"X-Job-Secret": "wrong"}),
        await api.post(SEND, headers={"X-Job-Secret": "contraseña".encode()}),
        await api.post(SEND, headers={"X-Job-Secret": ""}),
    ]
    monkeypatch.setattr(get_settings(), "notices_job_secret", "")
    refused += [await _run(api), await api.post(SEND, headers={"X-Job-Secret": ""})]

    assert unknown_route.status_code == 404
    assert [(r.status_code, r.content) for r in refused] == [(404, unknown_route.content)] * 6
    assert sender.attempts == []


async def test_it_says_when_email_is_not_configured(app: FastAPI, api: AsyncClient) -> None:
    app.dependency_overrides[get_email_sender] = lambda: None

    response = await _run(api)

    assert (response.status_code, response.json()["type"]) == (503, "email_unavailable")


# --- What it says ---------------------------------------------------------


async def test_one_email_gathers_everything_and_no_amount(
    factory: Factory, api: AsyncClient, sender: FlakySender, only_ana: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with factory() as session:
        ana = await _member(session)
        await _add_debt(session, ana, "Nevera <1>", 16)
        await _add_debt(session, ana, "Curso", 11)
        for name, spent in (("Comida", 150_001), ("Transporte", 90_000)):
            category = await _category(session, ana, name)
            await budget_service.set_budget(session, ana, category, 100_000)
            await _spend(session, ana, [category], spent, date(2025, 12, 3))
        await session.commit()

    assert await _counts(api) == (1, 0, 0)

    [message] = sender.sent
    assert (message.to, message.subject) == (ANA, "Tienes un pago por vencer")
    assert message.text.split("\n\n")[1:-1] == [
        "Cuota de Curso: venció el 11 de diciembre.",
        "Cuota de Nevera <1>: vence mañana, 16 de diciembre.",
        "Cuota de Moto: vence el 20 de diciembre.",
        "Presupuesto de Comida: superaste el límite de este mes.",
    ]
    assert f"{WEB}/ajustes/avisos" in message.text.split("\n\n")[-1]
    assert f'href="{WEB}/ajustes/avisos"' in message.html
    assert "Nevera &lt;1&gt;" in message.html
    for body in (message.text, message.html):
        assert "$" not in body
        assert re.search(r"\d{3}|\d[.,]\d", body) is None
    assert sorted(await _logged(factory)) == [
        ("budget_exceeded", "exceeded"), ("debt_installment", "overdue"),
        ("debt_installment", "soon"), ("debt_installment", "tomorrow"),
    ]


@pytest.mark.parametrize(
    ("day", "has_debt", "over_budget", "subject"),
    [
        (15, True, False, "Tienes un pago por vencer"),
        (19, True, False, "Tienes un pago por vencer"),
        (20, True, False, "Tienes un pago por vencer"),
        (15, True, True, "Tienes un pago por vencer"),
        (21, True, False, "Tienes avisos pendientes en Family Hub"),
        (15, False, True, "Tienes avisos pendientes en Family Hub"),
        (21, True, True, "Tienes avisos pendientes en Family Hub"),
    ],
    ids=[
        "soon", "tomorrow", "today", "soon and budget",
        "overdue", "budget", "overdue and budget",
    ],
)
async def test_the_subject_announces_a_payment_only_if_one_is_coming(
    factory: Factory, api: AsyncClient, sender: FlakySender, only_ana: None,
    monkeypatch: pytest.MonkeyPatch,
    day: int, has_debt: bool, over_budget: bool, subject: str,
) -> None:
    _at(monkeypatch, date(2025, 12, day))
    async with factory() as session:
        ana = await _member(session)
        if not has_debt:
            await session.execute(delete(Debt).where(Debt.member_id == ana.id))
        if over_budget:
            category = await _category(session, ana, "Comida")
            await budget_service.set_budget(session, ana, category, 100_000)
            await _spend(session, ana, [category], 150_000, date(2025, 12, 3))
        await session.commit()

    assert await _counts(api) == (1, 0, 0)

    assert sender.sent[0].subject == subject


async def test_each_stage_is_sent_once(
    api: AsyncClient, sender: FlakySender, only_ana: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    said = {}
    for day in range(14, 25):
        _at(monkeypatch, date(2025, 12, day))
        before = len(sender.sent)
        await _run(api)
        if len(sender.sent) > before:
            said[day] = sender.sent[-1].text.split("\n\n")[1]

    assert said == {
        15: "Cuota de Moto: vence el 20 de diciembre.",
        19: "Cuota de Moto: vence mañana, 20 de diciembre.",
        21: "Cuota de Moto: venció el 20 de diciembre.",
    }


async def test_a_missed_day_sends_only_the_stage_in_force(
    factory: Factory, api: AsyncClient, sender: FlakySender, only_ana: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _at(monkeypatch, date(2025, 12, 20))
    assert await _counts(api) == (1, 0, 0)

    assert "Cuota de Moto: vence hoy, 20 de diciembre." in sender.sent[0].text
    assert await _logged(factory) == [("debt_installment", "tomorrow")]


async def test_an_exceeded_budget_is_emailed_once_a_month(
    factory: Factory, api: AsyncClient, sender: FlakySender, only_ana: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with factory() as session:
        ana = await _member(session)
        await session.execute(delete(Debt).where(Debt.member_id == ana.id))
        category = await _category(session, ana, "Comida")
        await budget_service.set_budget(session, ana, category, 100_000)
        for day in (date(2025, 12, 3), date(2026, 1, 3)):
            await _spend(session, ana, [category], 200_000, day)
        await session.commit()

    sent = []
    for day in (date(2025, 12, 15), date(2025, 12, 16), date(2026, 1, 5), date(2026, 1, 6)):
        _at(monkeypatch, day)
        sent.append((await _counts(api))[0])

    assert sent == [1, 0, 1, 0]


async def test_dismissing_in_the_app_does_not_stop_the_email(
    factory: Factory, api: AsyncClient, sender: FlakySender, only_ana: None
) -> None:
    async with factory() as session:
        ana = await _member(session)
        debt_id = await session.scalar(select(Debt.id).where(Debt.member_id == ana.id))
        session.add(
            NoticeLog(
                id=new_id(), household_id=ana.household_id, member_id=ana.id,
                notice_key=f"debt_installment:{debt_id}:2025-12-20", stage="dismissed",
            )
        )
        await session.commit()

    assert await _counts(api) == (1, 0, 0)


# --- Who gets it ----------------------------------------------------------


async def test_only_active_members_who_asked_and_have_the_hub(
    factory: Factory, api: AsyncClient, sender: FlakySender
) -> None:
    await _set_user(factory, LUIS, personal_hub_enabled=False)
    async with factory() as session:
        (await _member(session)).status = "inactive"
        await session.commit()
    assert await _counts(api) == (0, 0, 0)

    await _set_user(factory, LUIS, personal_hub_enabled=True, notice_emails_enabled=False)
    assert await _counts(api) == (0, 0, 0)
    assert sender.attempts == []


async def test_each_person_gets_only_their_own(
    factory: Factory, api: AsyncClient, sender: FlakySender
) -> None:
    async with factory() as session:
        await _add_debt(session, await _member(session, LUIS), "Secreta", 18)
        await session.commit()

    assert await _counts(api) == (2, 0, 0)

    by_address = {message.to: message.text for message in sender.sent}
    assert "Secreta" in by_address[LUIS]
    assert "Secreta" not in by_address[ANA]


# --- Never twice, never lost ----------------------------------------------


async def test_two_runs_in_a_row_send_one_email(
    factory: Factory, api: AsyncClient, sender: FlakySender, only_ana: None
) -> None:
    assert await _counts(api) == (1, 0, 0)
    # Recorded between the two runs: it waits for tomorrow's email.
    async with factory() as session:
        await _add_debt(session, await _member(session), "Nueva", 17)
        await session.commit()

    assert await _counts(api) == (0, 1, 0)
    assert len(sender.attempts) == 1


async def test_two_runs_at_once_send_one_email(
    factory: Factory, api: AsyncClient, sender: FlakySender, only_ana: None
) -> None:
    async with factory() as holder:
        ana = await _member(holder)
        await holder.execute(
            select(HouseholdMember.id)
            .where(HouseholdMember.id == ana.id)
            .with_for_update(key_share=True)
        )
        runs = [asyncio.create_task(_counts(api)) for _ in range(2)]
        async with factory() as watcher:
            for _ in range(1000):  # up to 20 s: a busy computer needs them
                if (await watcher.scalar(WAITING) or 0) >= 2:
                    break
                await asyncio.sleep(0.02)
            else:
                pytest.fail("the two runs never overlapped")
        await holder.commit()

    assert sorted(await asyncio.gather(*runs)) == [(0, 1, 0), (1, 0, 0)]
    assert len(sender.attempts) == 1


async def test_a_failed_email_is_tried_again_with_the_same_key(
    factory: Factory, api: AsyncClient, sender: FlakySender, only_ana: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sender.down = {ANA}
    assert await _counts(api) == (0, 0, 1)
    assert await _logged(factory) == []

    sender.down = set()
    assert await _counts(api) == (1, 0, 0)
    first, second = sender.attempts
    assert first.idempotency_key == second.idempotency_key
    assert len(first.idempotency_key) <= 256

    _at(monkeypatch, date(2025, 12, 19))
    await _run(api)
    assert sender.attempts[-1].idempotency_key != first.idempotency_key


async def test_one_persons_failure_does_not_stop_the_others(
    factory: Factory, api: AsyncClient, sender: FlakySender, monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.INFO, logger="family_api")
    async with factory() as session:
        ana_id = (await _member(session)).id
    working = notice_emails.notices_on

    async def broken(session: AsyncSession, member: HouseholdMember, today: date) -> Any:
        if member.id == ana_id:
            raise RuntimeError(f"no figures for {ANA}")
        return await working(session, member, today)

    monkeypatch.setattr(notice_emails, "notices_on", broken)

    assert await _counts(api) == (1, 0, 1)
    assert [message.to for message in sender.sent] == [LUIS]
    assert "1 sent, 0 skipped, 1 failed" in caplog.text
    for private in ("example.com", "Moto", str(ana_id)):
        assert private not in caplog.text


async def test_whoever_does_not_fit_counts_as_failed_and_goes_next(
    factory: Factory, api: AsyncClient, sender: FlakySender, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert notice_emails.MAX_EMAILS_PER_RUN == 60
    monkeypatch.setattr(notice_emails, "MAX_EMAILS_PER_RUN", 1)

    assert await _counts(api) == (1, 0, 1)
    assert len(sender.attempts) == 1
    assert await _counts(api) == (1, 1, 0)
    assert {message.to for message in sender.sent} == set(EMAILS)


async def test_a_payment_recorded_in_time_sends_nothing(
    factory: Factory, api: AsyncClient, only_ana: None
) -> None:
    async with factory() as session:
        ana = await _member(session)
        debt_id: UUID | None = await session.scalar(
            select(Debt.id).where(Debt.member_id == ana.id)
        )
        assert debt_id is not None
        await debt_service.add_payment(session, ana, debt_id, 1_000, date(2025, 12, 2), None)
        await session.commit()

    assert await _counts(api) == (0, 1, 0)
