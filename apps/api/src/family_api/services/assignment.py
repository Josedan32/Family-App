"""Assignment by lowest accumulated effort.

NOT a rotation. Round-robin was rejected because it ignores that mopping costs
more than taking out the rubbish, and random was rejected because it permits
exactly the "10 chores versus 2" outcome the module exists to prevent.
"""

import random
import secrets
from datetime import UTC, date, datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.chore import (
    Chore,
    ChoreAssignment,
    ChoreCycle,
    ChoreCycleView,
    MemberAbsence,
)
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.user import User
from family_api.errors import (
    DomainError,
    ForbiddenRoleError,
    InactiveMemberError,
    NotFoundError,
)
from family_api.ids import new_id
from family_api.periods import today_in
from family_api.recurrence import occurrences
from family_api.schemas.chore import AssignmentResponse
from family_api.services.chores import list_chores
from family_api.services.effort import (
    ELIGIBLE_ROLES,
    absent_member_ids,
    effort_balances,
    eligible_members,
)
from family_api.services.members import require_admin


class CycleExistsError(DomainError):
    type_slug = "cycle_exists"
    status = 409
    title = "Ya existe un ciclo que empieza ese día"


def choose_assignee(
    candidates: list[UUID], balances: dict[UUID, int], rng: random.Random
) -> UUID:
    """Lowest balance wins; ties are broken at random.

    The random tie-break is not decoration. Sorting by name or join date hands
    the same person the same chore every cycle, forever (FR-M8-07).
    """
    if not candidates:
        raise ValueError("No eligible members to assign to")
    lowest = min(balances.get(c, 0) for c in candidates)
    tied = [c for c in candidates if balances.get(c, 0) == lowest]
    return rng.choice(tied)


async def generate_cycle(
    session: AsyncSession,
    member: HouseholdMember,
    starts_on: date,
    ends_on: date,
    seed: int | None = None,
) -> ChoreCycle:
    """Draw a cycle's assignments, recording the seed that produced them.

    The seed is persisted (FR-M8-17) so the draw is reproducible: the wheel
    replays the identical spin for every viewer, and the same seed re-run
    yields the same assignments.
    """
    require_admin(member)
    if seed is None:
        seed = secrets.randbits(48)
    rng = random.Random(seed)

    household = await session.get(Household, member.household_id)
    assert household is not None

    cycle = ChoreCycle(
        id=new_id(), household_id=household.id, starts_on=starts_on,
        ends_on=ends_on, seed=seed,
    )
    session.add(cycle)
    try:
        await session.flush()
    except IntegrityError as exc:
        await session.rollback()
        raise CycleExistsError from exc

    chores = await list_chores(session, member)
    members = await eligible_members(session, household.id)
    balances = await effort_balances(session, household, starts_on)

    # Build every occurrence first, then walk them in date order, so a chore due
    # on the 1st is assigned before one due on the 5th and the provisional
    # balance updates spread work across the cycle instead of piling it on
    # whoever started lowest. Chores marked `applies_to_all` never enter this
    # pool — they are not divided by effort at all (see loop below).
    slots: list[tuple[Chore, date]] = []
    for chore in chores:
        if chore.applies_to_all:
            continue
        for due_on in occurrences(chore.frequency, starts_on, ends_on):
            slots.append((chore, due_on))
    slots.sort(key=lambda slot: slot[1])

    for chore, due_on in slots:
        absent = await absent_member_ids(session, household.id, due_on)
        candidates = [m.id for m in members if m.id not in absent]
        if not candidates:
            # Everyone is away. Record it rather than silently dropping the chore.
            session.add(
                ChoreAssignment(
                    id=new_id(), household_id=household.id, cycle_id=cycle.id,
                    chore_id=chore.id, member_id=members[0].id, due_on=due_on,
                    status="skipped", effort_points=chore.effort_points,
                )
            )
            continue

        chosen = choose_assignee(candidates, balances, rng)
        session.add(
            ChoreAssignment(
                id=new_id(), household_id=household.id, cycle_id=cycle.id,
                chore_id=chore.id, member_id=chosen, due_on=due_on,
                status="pending",
                # Frozen now (FR-M8-04).
                effort_points=chore.effort_points,
            )
        )
        # Provisional: assume it gets done, so the next slot goes elsewhere.
        balances[chosen] = balances.get(chosen, 0) + chore.effort_points

    # `applies_to_all` chores: one row per eligible member, every occurrence.
    # No `choose_assignee`, no balance bookkeeping — everyone owes it equally,
    # so it cannot skew who gets picked for the chores above.
    for chore in chores:
        if not chore.applies_to_all:
            continue
        for due_on in occurrences(chore.frequency, starts_on, ends_on):
            absent = await absent_member_ids(session, household.id, due_on)
            for member_id in (m.id for m in members if m.id not in absent):
                session.add(
                    ChoreAssignment(
                        id=new_id(), household_id=household.id, cycle_id=cycle.id,
                        chore_id=chore.id, member_id=member_id, due_on=due_on,
                        status="pending", effort_points=chore.effort_points,
                    )
                )

    await session.flush()
    return cycle


async def _redeal(
    session: AsyncSession,
    household: Household,
    assignments: list[ChoreAssignment],
    today: date,
) -> None:
    """Hand already-drawn chores to whoever the draw would pick now.

    The draw's own rule (FR-M8-06, FR-M8-07): the lowest balance among the
    members free that day, ties at random. The balance also counts what each
    member already holds from today on, so the chores being moved spread out
    instead of piling on whoever happens to be lowest.
    """
    if not assignments:
        return
    moving = [a.id for a in assignments]
    members = await eligible_members(session, household.id)
    balances = await effort_balances(session, household, today)
    held = await session.execute(
        select(ChoreAssignment.member_id, func.sum(ChoreAssignment.effort_points))
        .where(
            ChoreAssignment.household_id == household.id,
            ChoreAssignment.status == "pending",
            ChoreAssignment.due_on >= today,
            ChoreAssignment.id.not_in(moving),
        )
        .group_by(ChoreAssignment.member_id)
    )
    for member_id, points in held:
        balances[member_id] = balances.get(member_id, 0) + int(points)

    rng = random.Random(secrets.randbits(48))
    for assignment in sorted(assignments, key=lambda a: a.due_on):
        absent = await absent_member_ids(session, household.id, assignment.due_on)
        candidates = [m.id for m in members if m.id not in absent]
        if not candidates:
            # Everyone is away, as in the draw: recorded, not silently dropped.
            assignment.status = "skipped"
            continue
        chosen = choose_assignee(candidates, balances, rng)
        assignment.member_id = chosen
        balances[chosen] = balances.get(chosen, 0) + assignment.effort_points


async def hand_over_absence(session: AsyncSession, absence: MemberAbsence) -> None:
    """FR-M8-12 for a cycle drawn before the absence was declared.

    Chores already done keep their credit. A chore everyone owes on their own
    is dropped for the absent member: the others already hold their own row.
    """
    household = await session.get(Household, absence.household_id)
    assert household is not None
    rows = (
        await session.execute(
            select(ChoreAssignment, Chore.applies_to_all)
            .join(Chore, Chore.id == ChoreAssignment.chore_id)
            .where(
                ChoreAssignment.member_id == absence.member_id,
                ChoreAssignment.status == "pending",
                ChoreAssignment.due_on >= absence.starts_on,
                ChoreAssignment.due_on <= absence.ends_on,
            )
        )
    ).all()
    for assignment, for_everyone in rows:
        if for_everyone:
            assignment.status = "skipped"
    await _redeal(
        session, household,
        [assignment for assignment, for_everyone in rows if not for_everyone],
        today_in(household.timezone),
    )
    await session.flush()


async def deal_in(session: AsyncSession, member: HouseholdMember) -> None:
    """Deal someone who joins mid-cycle into what is left of it.

    From today on, the chores still pending are dealt again with the newcomer
    in the pool, exactly as if the cycle had been drawn with them in it. What
    is past or done stays where it is. They also owe every "everyone" chore
    from today.
    """
    if member.role not in ELIGIBLE_ROLES:
        return
    household = await session.get(Household, member.household_id)
    assert household is not None
    today = today_in(household.timezone)
    cycles = list(
        await session.scalars(
            select(ChoreCycle).where(
                ChoreCycle.household_id == household.id, ChoreCycle.ends_on >= today
            )
        )
    )
    if not cycles:
        return

    # Someone who comes back still holds the ones they had.
    held = {
        (chore_id, due_on)
        for chore_id, due_on in await session.execute(
            select(ChoreAssignment.chore_id, ChoreAssignment.due_on).where(
                ChoreAssignment.member_id == member.id, ChoreAssignment.due_on >= today
            )
        )
    }
    for_everyone = [c for c in await list_chores(session, member) if c.applies_to_all]
    for cycle in cycles:
        for chore in for_everyone:
            for due_on in occurrences(chore.frequency, cycle.starts_on, cycle.ends_on):
                if due_on >= today and (chore.id, due_on) not in held:
                    session.add(
                        ChoreAssignment(
                            id=new_id(), household_id=household.id, cycle_id=cycle.id,
                            chore_id=chore.id, member_id=member.id, due_on=due_on,
                            status="pending", effort_points=chore.effort_points,
                        )
                    )
    await session.flush()

    remaining = list(
        await session.scalars(
            select(ChoreAssignment)
            .join(Chore, Chore.id == ChoreAssignment.chore_id)
            .where(
                ChoreAssignment.cycle_id.in_([c.id for c in cycles]),
                ChoreAssignment.status == "pending",
                ChoreAssignment.due_on >= today,
                Chore.applies_to_all.is_(False),
            )
        )
    )
    await _redeal(session, household, remaining, today)
    await session.flush()


async def current_cycle(
    session: AsyncSession, household_id: UUID, on: date | None = None
) -> ChoreCycle | None:
    on = on or date.today()
    cycle = await session.scalar(
        select(ChoreCycle)
        .where(
            ChoreCycle.household_id == household_id,
            ChoreCycle.starts_on <= on,
            ChoreCycle.ends_on >= on,
        )
        .order_by(ChoreCycle.starts_on.desc())
    )
    return cycle


async def is_cycle_seen(session: AsyncSession, member: HouseholdMember, cycle_id: UUID) -> bool:
    view = await session.scalar(
        select(ChoreCycleView).where(
            ChoreCycleView.cycle_id == cycle_id, ChoreCycleView.member_id == member.id
        )
    )
    return view is not None


async def mark_cycle_seen(
    session: AsyncSession, member: HouseholdMember, cycle_id: UUID
) -> None:
    cycle = await session.get(ChoreCycle, cycle_id)
    if cycle is None or cycle.household_id != member.household_id:
        raise NotFoundError
    if await is_cycle_seen(session, member, cycle_id):
        return
    session.add(
        ChoreCycleView(
            id=new_id(), household_id=member.household_id,
            cycle_id=cycle_id, member_id=member.id,
        )
    )
    try:
        await session.flush()
    except IntegrityError:
        # Two taps racing each other both tried to insert the same row.
        await session.rollback()


async def _load_assignment(
    session: AsyncSession, member: HouseholdMember, assignment_id: UUID
) -> ChoreAssignment:
    assignment = await session.scalar(
        select(ChoreAssignment).where(
            ChoreAssignment.id == assignment_id,
            ChoreAssignment.household_id == member.household_id,
        )
    )
    if assignment is None:
        raise NotFoundError
    return assignment


async def complete_assignment(
    session: AsyncSession, member: HouseholdMember, assignment_id: UUID
) -> ChoreAssignment:
    assignment = await _load_assignment(session, member, assignment_id)
    if assignment.member_id != member.id and member.role != "admin":
        raise ForbiddenRoleError
    assignment.status = "done"
    assignment.completed_at = datetime.now(UTC)
    # Credit follows whoever actually did it (FR-M8-11).
    assignment.completed_by_member_id = member.id
    await session.flush()
    return assignment


async def reassign_assignment(
    session: AsyncSession,
    member: HouseholdMember,
    assignment_id: UUID,
    new_member_id: UUID,
) -> ChoreAssignment:
    assignment = await _load_assignment(session, member, assignment_id)
    if assignment.member_id != member.id and member.role != "admin":
        raise ForbiddenRoleError

    target = await session.get(HouseholdMember, new_member_id)
    if target is None or target.household_id != member.household_id:
        raise NotFoundError
    if target.status != "active":
        raise InactiveMemberError
    if target.role == "guest":
        raise ForbiddenRoleError

    assignment.member_id = target.id
    await session.flush()
    return assignment


async def list_cycle_assignments(
    session: AsyncSession,
    cycle_id: UUID,
    member_id: UUID | None = None,
    status: str | None = None,
    due_from: date | None = None,
    due_to: date | None = None,
) -> list[ChoreAssignment]:
    stmt = select(ChoreAssignment).where(ChoreAssignment.cycle_id == cycle_id)
    if member_id is not None:
        stmt = stmt.where(ChoreAssignment.member_id == member_id)
    if status is not None:
        stmt = stmt.where(ChoreAssignment.status == status)
    if due_from is not None:
        stmt = stmt.where(ChoreAssignment.due_on >= due_from)
    if due_to is not None:
        stmt = stmt.where(ChoreAssignment.due_on <= due_to)
    return list(await session.scalars(stmt.order_by(ChoreAssignment.due_on)))


async def to_assignment_responses(
    session: AsyncSession, assignments: list[ChoreAssignment]
) -> list[AssignmentResponse]:
    if not assignments:
        return []

    chore_ids = {a.chore_id for a in assignments}
    member_ids = {a.member_id for a in assignments}
    # One batched read for the whole catalogue — never a query per row.
    chore_rows = await session.execute(
        select(
            Chore.id, Chore.name, Chore.activities, Chore.requirements, Chore.expectation
        ).where(Chore.id.in_(chore_ids))
    )
    chores: dict[UUID, tuple[str, list[str], list[str], str | None]] = {
        row[0]: (row[1], row[2], row[3], row[4]) for row in chore_rows
    }
    EMPTY: tuple[str, list[str], list[str], str | None] = ("", [], [], None)

    member_rows_result = await session.execute(
        select(HouseholdMember.id, User.display_name, User.photo_url)
        .join(User, User.id == HouseholdMember.user_id)
        .where(HouseholdMember.id.in_(member_ids))
    )
    member_rows: dict[UUID, tuple[str, str | None]] = {
        row[0]: (row[1], row[2]) for row in member_rows_result
    }
    EMPTY_MEMBER: tuple[str, str | None] = ("", None)

    return [
        AssignmentResponse(
            id=a.id, chore_id=a.chore_id,
            chore_name=chores.get(a.chore_id, EMPTY)[0],
            chore_activities=chores.get(a.chore_id, EMPTY)[1],
            chore_requirements=chores.get(a.chore_id, EMPTY)[2],
            chore_expectation=chores.get(a.chore_id, EMPTY)[3],
            member_id=a.member_id,
            member_name=member_rows.get(a.member_id, EMPTY_MEMBER)[0],
            member_photo_url=member_rows.get(a.member_id, EMPTY_MEMBER)[1],
            due_on=a.due_on, status=a.status, effort_points=a.effort_points,
            completed_at=a.completed_at, completed_by_member_id=a.completed_by_member_id,
        )
        for a in assignments
    ]
