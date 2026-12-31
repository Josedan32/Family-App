"""The daily email with a person's notices.

Runs twice a day, because the scheduler never retries: the second run covers a
failure of the first. Each person gets at most one email a day.
"""

import logging
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from hashlib import sha256
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import Select, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from family_api.config import get_settings
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.notice import NoticeLog
from family_api.db.models.user import User
from family_api.ids import new_id
from family_api.periods import now_in
from family_api.services.email import EmailMessage, EmailSender, notices_email
from family_api.services.notices import Notice, notices_on

logger = logging.getLogger(__name__)

# The email plan allows 100 a day, and password recovery needs its share.
MAX_EMAILS_PER_RUN = 60

Stage = Literal["soon", "tomorrow", "overdue", "exceeded"]
Outcome = Literal["sent", "skipped", "failed"]

_MONTHS = (
    "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
    "septiembre", "octubre", "noviembre", "diciembre",
)
_LABELS = {
    "card_payment": "Tarjeta", "debt_installment": "Cuota de", "budget": "Presupuesto de",
}


@dataclass(frozen=True)
class RunCounts:
    sent: int
    skipped: int
    failed: int


def _stage(notice: Notice) -> Stage | None:
    """The stage in force today. One missed on an earlier day is never made up."""
    if notice.state == "exceeded":
        return "exceeded"
    if notice.days_left is None:
        return None
    if notice.days_left < 0:
        return "overdue"
    return "tomorrow" if notice.days_left <= 1 else "soon"


def _when(due_on: date, days_left: int) -> str:
    day = f"{due_on.day} de {_MONTHS[due_on.month - 1]}"
    if days_left < 0:
        return f"venció el {day}"
    if days_left == 0:
        return f"vence hoy, {day}"
    if days_left == 1:
        return f"vence mañana, {day}"
    return f"vence el {day}"


def _line(notice: Notice) -> str:
    subject = f"{_LABELS[notice.kind]} {notice.name}"
    if notice.due_on is None or notice.days_left is None:
        return f"{subject}: superaste el límite de este mes."
    return f"{subject}: {_when(notice.due_on, notice.days_left)}."


def _message(
    member_id: UUID, to: str, today: date, pending: Sequence[tuple[Notice, Stage]]
) -> EmailMessage:
    # The same content on the same day gives the same key, so a run that sent
    # the email and died before recording it cannot send it again.
    included = "\n".join(sorted(f"{notice.key} {stage}" for notice, stage in pending))
    digest = sha256(f"{member_id}\n{today.isoformat()}\n{included}".encode()).hexdigest()
    return notices_email(
        to=to, lines=[_line(notice) for notice, _ in pending],
        payment_is_coming=any(stage in ("soon", "tomorrow") for _, stage in pending),
        web_base_url=get_settings().web_base_url, idempotency_key=f"notices/{digest}",
    )


# Quoted: SQLAlchemy 2.0 cannot evaluate the row types as 2.1 writes them.
def _recipients() -> "Select[HouseholdMember, str, str]":
    return (
        select(HouseholdMember, User.email, Household.timezone)
        .join(User, User.id == HouseholdMember.user_id)
        .join(Household, Household.id == HouseholdMember.household_id)
        .where(
            HouseholdMember.status == "active",
            User.notice_emails_enabled,
            User.personal_hub_enabled,
        )
        .order_by(HouseholdMember.id)
    )


async def _send_to(
    session: AsyncSession, sender: EmailSender, member_id: UUID, *, has_room: bool
) -> Outcome:
    # Read again: they may have turned the emails off since the run began.
    row = (
        await session.execute(_recipients().where(HouseholdMember.id == member_id))
    ).one_or_none()
    if row is None:
        return "skipped"
    member, email, timezone = row
    now = now_in(timezone)
    in_force = await notices_on(session, member, now.date())
    # Working out the figures locks the cards: let go before the slow part.
    await session.commit()

    # A second run at the same time waits here, then finds the log written.
    await session.execute(
        select(HouseholdMember.id)
        .where(HouseholdMember.id == member_id)
        .with_for_update(key_share=True)
    )
    logged = (
        await session.scalars(
            select(NoticeLog).where(
                NoticeLog.member_id == member_id, NoticeLog.stage != "dismissed"
            )
        )
    ).all()
    if any(
        entry.created_at.astimezone(ZoneInfo(timezone)).date() == now.date()
        for entry in logged
    ):
        return "skipped"
    done = {(entry.notice_key, entry.stage) for entry in logged}
    pending = [
        (notice, stage)
        for notice in in_force
        if (stage := _stage(notice)) is not None and (notice.key, stage) not in done
    ]
    if not pending:
        return "skipped"
    if not has_room or not await sender.send(
        _message(member_id, email, now.date(), pending)
    ):
        return "failed"
    await session.execute(
        insert(NoticeLog).values(
            [
                {
                    "id": new_id(), "household_id": member.household_id,
                    "member_id": member_id, "notice_key": notice.key, "stage": stage,
                    "created_at": now,
                }
                for notice, stage in pending
            ]
        )
    )
    await session.commit()
    return "sent"


async def send_all(
    factory: async_sessionmaker[AsyncSession], sender: EmailSender
) -> RunCounts:
    async with factory() as session:
        member_ids = [member.id for member, _, _ in await session.execute(_recipients())]

    counts: Counter[Outcome] = Counter()
    for member_id in member_ids:
        has_room = counts["sent"] + counts["failed"] < MAX_EMAILS_PER_RUN
        try:
            async with factory() as session:
                outcome = await _send_to(session, sender, member_id, has_room=has_room)
        except Exception as error:
            # The type only: a database error quotes its parameters.
            logger.error("Notices not sent to one person: %s", type(error).__name__)
            outcome = "failed"
        counts[outcome] += 1

    logger.info(
        "Notices: %d sent, %d skipped, %d failed",
        counts["sent"], counts["skipped"], counts["failed"],
    )
    return RunCounts(counts["sent"], counts["skipped"], counts["failed"])
