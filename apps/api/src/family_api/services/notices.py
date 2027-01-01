"""What a member should not miss: payments falling due and budgets running out.

Derived on every read and never stored, so a notice is gone as soon as the
payment is recorded. `notice_log` only remembers what was dismissed or emailed.
"""

from dataclasses import dataclass
from datetime import date
from typing import Literal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.notice import NoticeLog
from family_api.db.models.user import User
from family_api.errors import DomainError, NotFoundError
from family_api.ids import new_id
from family_api.periods import month_bounds, today_in
from family_api.services import budgets as budget_service
from family_api.services import credit_cards as credit_card_service
from family_api.services import debts as debt_service
from family_api.services import modules as module_service
from family_api.services import plan_month as plan_service
from family_api.services.debt_standing import DUE_SOON_DAYS

NoticeKind = Literal["card_payment", "debt_installment", "budget"]
NoticeState = Literal["overdue", "soon", "exceeded", "near"]

# The module each kind belongs to: switched off, its notices wait.
_MODULE: dict[NoticeKind, str] = {
    "card_payment": "cards", "debt_installment": "debts", "budget": "budgets",
}

NEAR_LIMIT_BP = 8_000
# Most urgent first.
_ORDER: dict[NoticeState, int] = {"overdue": 0, "soon": 1, "exceeded": 2, "near": 3}


class NoticeOverdueError(DomainError):
    type_slug = "notice_overdue"
    status = 409
    title = "Un pago en mora no se puede descartar"


@dataclass(frozen=True)
class Notice:
    # Stable across reads: kind, what it is about, and its due date or month.
    key: str
    kind: NoticeKind
    state: NoticeState
    subject_id: UUID
    name: str
    due_on: date | None
    days_left: int | None

    @property
    def can_dismiss(self) -> bool:
        return self.state != "overdue"


def _payment(
    kind: Literal["card_payment", "debt_installment"],
    subject_id: UUID,
    name: str,
    due_on: date,
    today: date,
) -> Notice:
    days_left = (due_on - today).days
    return Notice(
        key=f"{kind}:{subject_id}:{due_on.isoformat()}", kind=kind,
        state="overdue" if days_left < 0 else "soon",
        subject_id=subject_id, name=name, due_on=due_on, days_left=days_left,
    )


async def _card_notices(session: AsyncSession, member_id: UUID, today: date) -> list[Notice]:
    found = []
    for card in await credit_card_service.list_cards(session, member_id):
        # Closes the pending cut-offs first; prefers the bank's own figures.
        figures = await credit_card_service.card_figures(session, card, today)
        due_on = figures.payment_due_on
        if (
            due_on is not None
            and figures.balance.remaining_minimum_minor > 0
            and (due_on - today).days <= DUE_SOON_DAYS
        ):
            found.append(_payment("card_payment", card.id, card.nickname, due_on, today))
    return found


async def _debt_notices(session: AsyncSession, member_id: UUID, today: date) -> list[Notice]:
    return [
        _payment("debt_installment", debt.id, debt.name, figures.standing.next_due_on, today)
        for debt, figures in await debt_service.list_debts_with_figures(
            session, member_id, today
        )
        if figures.standing.state in ("due_soon", "overdue")
        and figures.standing.next_due_on is not None
    ]


async def _budget_notices(
    session: AsyncSession, member: HouseholdMember, today: date
) -> list[Notice]:
    month = f"{today.year:04d}-{today.month:02d}"
    lines, _ = await budget_service.budget_figures(session, member, *month_bounds(month))
    planned = await plan_service.spending_lines(session, member, today)
    found = []
    for spending in planned:
        if spending.used_bp >= NEAR_LIMIT_BP:
            reached: NoticeState = "exceeded" if spending.over_minor else "near"
            found.append(
                Notice(
                    key=f"plan_{reached}:{spending.source_id}:{month}", kind="budget",
                    state=reached, subject_id=spending.source_id, name=spending.name,
                    due_on=None, days_left=None,
                )
            )
    # A category with a line in the plan warns once, through its line.
    covered = {
        spending.line.category_id
        for spending in planned
        if spending.line and spending.line.subcategory_id is None
    }
    for line in lines:
        if line.used_bp is None or line.used_bp < NEAR_LIMIT_BP or line.category_id in covered:
            continue
        state: NoticeState = "exceeded" if line.exceeded else "near"
        found.append(
            Notice(
                key=f"budget_{state}:{line.category_id}:{month}", kind="budget", state=state,
                subject_id=line.category_id, name=line.name, due_on=None, days_left=None,
            )
        )
    return found


async def notices_on(
    session: AsyncSession, member: HouseholdMember, today: date
) -> list[Notice]:
    """Every notice in force, dismissed ones included, most urgent first."""
    found = [
        *await _card_notices(session, member.id, today),
        *await _debt_notices(session, member.id, today),
        *await _budget_notices(session, member, today),
    ]
    disabled = await module_service.disabled_for(session, member)
    found = [notice for notice in found if _MODULE[notice.kind] not in disabled]
    found.sort(key=lambda n: (_ORDER[n.state], n.due_on or date.max, n.name.casefold(), n.key))
    return found


async def _today(session: AsyncSession, member: HouseholdMember) -> date:
    return today_in((await session.get_one(Household, member.household_id)).timezone)


async def _dismissed(session: AsyncSession, member_id: UUID) -> set[str]:
    return set(
        await session.scalars(
            select(NoticeLog.notice_key).where(
                NoticeLog.member_id == member_id, NoticeLog.stage == "dismissed"
            )
        )
    )


async def current_notices(session: AsyncSession, member: HouseholdMember) -> list[Notice]:
    """What the app shows. A dismissed payment comes back once it is overdue."""
    dismissed = await _dismissed(session, member.id)
    return [
        notice
        for notice in await notices_on(session, member, await _today(session, member))
        if not notice.can_dismiss or notice.key not in dismissed
    ]


async def dismiss(session: AsyncSession, member: HouseholdMember, key: str) -> None:
    in_force = {
        notice.key: notice
        for notice in await notices_on(session, member, await _today(session, member))
    }
    notice = in_force.get(key)
    if notice is None:
        if key in await _dismissed(session, member.id):
            return
        raise NotFoundError
    if not notice.can_dismiss:
        raise NoticeOverdueError
    await session.execute(
        insert(NoticeLog)
        .values(
            id=new_id(), household_id=member.household_id, member_id=member.id,
            notice_key=key, stage="dismissed",
        )
        .on_conflict_do_nothing(constraint="uq_notice_log")
    )


async def emails_enabled(session: AsyncSession, member: HouseholdMember) -> bool:
    return (await session.get_one(User, member.user_id)).notice_emails_enabled


async def set_emails_enabled(
    session: AsyncSession, member: HouseholdMember, enabled: bool
) -> None:
    (await session.get_one(User, member.user_id)).notice_emails_enabled = enabled
    await session.flush()
