"""The monthly plan a member writes: sections, lines and subcategories.

A line repeats by itself, so no month has to be created. Anyone else's is a
404, for an administrator too.
"""

from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import date
from typing import Literal
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.dates import add_months
from family_api.db.models.credit_card import CreditCardPurchase
from family_api.db.models.household import HouseholdMember
from family_api.db.models.plan import PlanLine, PlanSection, Subcategory
from family_api.db.models.savings import SavingsGoal
from family_api.db.models.seeded import Category
from family_api.db.models.transaction import Transaction
from family_api.errors import DomainError, NotFoundError
from family_api.ids import new_id
from family_api.services import plan_links, recurring_rules
from family_api.services.transactions import CategoryKindMismatchError

SectionKind = Literal["income", "bill", "debt", "spend", "save"]
Scope = Literal["onward", "only"]

DEFAULT_SECTIONS: tuple[tuple[SectionKind, str], ...] = (
    ("income", "Entra"), ("bill", "Fijos"), ("debt", "Deudas"),
    ("spend", "Vives y disfrutas"), ("save", "Ahorro"),
)


class PlanExistsError(DomainError):
    type_slug = "plan_exists"
    status = 409
    title = "Ya tienes un plan"


class SectionInUseError(DomainError):
    type_slug = "section_in_use"
    status = 409
    title = "Quita primero lo que hay en esa sección"


class LastSectionError(DomainError):
    type_slug = "last_section"
    status = 409
    title = "Deja al menos una sección de cada tipo"


class DebtSectionError(DomainError):
    type_slug = "debt_section"
    status = 422
    title = "Las deudas y las tarjetas se agregan en su módulo"


class PlanCategoryRequiredError(DomainError):
    type_slug = "plan_category_required"
    status = 422
    title = "Elige una categoría"


class PlanMonthsError(DomainError):
    type_slug = "plan_months"
    status = 422
    title = "Revisa los meses: no queda ninguno"


class DuplicateSubcategoryError(DomainError):
    type_slug = "duplicate_subcategory"
    status = 409
    title = "Ya tienes una subcategoría con ese nombre"


@dataclass(frozen=True)
class LineInput:
    name: str
    amount_minor: int
    starts_month: date
    due_day: int | None = None
    ends_month: date | None = None
    months: list[int] | None = None
    category_id: UUID | None = None
    subcategory_id: UUID | None = None
    goal_id: UUID | None = None
    counts_next_month: bool = False
    is_reserved: bool = False


@dataclass(frozen=True)
class SectionInput:
    name: str
    kind: str
    id: UUID | None = None


@dataclass(frozen=True)
class StartLine:
    kind: str
    line: LineInput
    # What was repeated until now and the plan takes over.
    recurring_rule_id: UUID | None = None


# --- Sections -------------------------------------------------------------


async def _lock(session: AsyncSession, member: HouseholdMember) -> None:
    """One change to a plan at a time: two tabs must not create it twice."""
    await session.execute(
        select(HouseholdMember.id).where(HouseholdMember.id == member.id).with_for_update()
    )


async def list_sections(session: AsyncSession, member_id: UUID) -> list[PlanSection]:
    return list(
        await session.scalars(
            select(PlanSection)
            .where(PlanSection.member_id == member_id)
            .order_by(PlanSection.position, PlanSection.id)
        )
    )


async def list_lines(session: AsyncSession, member_id: UUID) -> list[PlanLine]:
    return list(
        await session.scalars(
            select(PlanLine)
            .where(PlanLine.member_id == member_id)
            .order_by(PlanLine.position, PlanLine.id)
        )
    )


async def ensure_sections(
    session: AsyncSession, member: HouseholdMember
) -> list[PlanSection]:
    await _lock(session, member)
    sections = await list_sections(session, member.id)
    if not sections:
        sections = [
            PlanSection(
                id=new_id(), household_id=member.household_id, member_id=member.id,
                kind=kind, name=name, position=position,
            )
            for position, (kind, name) in enumerate(DEFAULT_SECTIONS)
        ]
        session.add_all(sections)
        await session.flush()
    return sections


async def save_sections(
    session: AsyncSession, member: HouseholdMember, wanted: Sequence[SectionInput]
) -> list[PlanSection]:
    """The whole list, in order. What is missing from it is deleted, and only
    while empty; the kind of an existing one never changes."""
    current = {section.id: section for section in await ensure_sections(session, member)}
    kept = {section.id for section in wanted if section.id is not None}
    if not kept <= current.keys():
        raise NotFoundError
    kinds = {current[s.id].kind if s.id is not None else s.kind for s in wanted}
    if kinds != {kind for kind, _ in DEFAULT_SECTIONS}:
        raise LastSectionError
    dropped = current.keys() - kept
    if dropped and await session.scalar(
        select(PlanLine.id).where(PlanLine.section_id.in_(dropped)).limit(1)
    ):
        raise SectionInUseError
    for section_id in dropped:
        await session.delete(current[section_id])
    for position, section in enumerate(wanted):
        if section.id is None:
            session.add(
                PlanSection(
                    id=new_id(), household_id=member.household_id, member_id=member.id,
                    kind=section.kind, name=section.name, position=position,
                )
            )
        else:
            current[section.id].name = section.name
            current[section.id].position = position
    await session.flush()
    return await list_sections(session, member.id)


async def _own_section(
    session: AsyncSession, member: HouseholdMember, section_id: UUID
) -> PlanSection:
    section = await session.scalar(
        select(PlanSection).where(
            PlanSection.id == section_id, PlanSection.member_id == member.id
        )
    )
    if section is None:
        raise NotFoundError
    return section


# --- Lines ----------------------------------------------------------------


def _has_a_month(line: LineInput) -> bool:
    if line.ends_month is None:
        return True
    if line.ends_month < line.starts_month:
        return False
    if not line.months:
        return True
    months, month = set(line.months), line.starts_month
    for _ in range(12):
        if month > line.ends_month:
            return False
        if month.month in months:
            return True
        month = add_months(month, 1)
    return False


async def _checked(
    session: AsyncSession, member: HouseholdMember, kind: str, line: LineInput
) -> LineInput:
    """Only what its section uses, and nothing that is not the member's."""
    if kind == "debt":
        raise DebtSectionError
    if not _has_a_month(line):
        raise PlanMonthsError
    reserved = line.is_reserved and kind == "spend"
    line = replace(
        line,
        is_reserved=reserved,
        counts_next_month=line.counts_next_month and kind == "income",
        due_day=line.due_day if kind in ("income", "bill") else None,
        goal_id=line.goal_id if kind == "save" else None,
        months=sorted(set(line.months)) if line.months else None,
    )
    if kind == "save" or reserved:
        line = replace(line, category_id=None, subcategory_id=None)
        if line.goal_id is not None and not await session.scalar(
            select(SavingsGoal.id).where(
                SavingsGoal.id == line.goal_id, SavingsGoal.member_id == member.id
            )
        ):
            raise NotFoundError
        return line
    if line.category_id is None:
        raise PlanCategoryRequiredError
    category = await _category(session, member, line.category_id)
    if category.kind != ("income" if kind == "income" else "expense"):
        raise CategoryKindMismatchError
    if line.subcategory_id is not None:
        subcategory = await plan_links.own_subcategory(session, member, line.subcategory_id)
        if subcategory.category_id != category.id:
            raise plan_links.SubcategoryMismatchError
    return line


async def _category(
    session: AsyncSession, member: HouseholdMember, category_id: UUID
) -> Category:
    category = await session.scalar(
        select(Category).where(
            Category.id == category_id, Category.household_id == member.household_id
        )
    )
    if category is None:
        raise NotFoundError
    return category


def _fill(row: PlanLine, line: LineInput) -> None:
    for name in LineInput.__dataclass_fields__:
        setattr(row, name, getattr(line, name))


def _values(row: PlanLine) -> LineInput:
    return LineInput(**{name: getattr(row, name) for name in LineInput.__dataclass_fields__})


def _row(member: HouseholdMember, section_id: UUID, position: int, line: LineInput) -> PlanLine:
    row = PlanLine(
        id=new_id(), household_id=member.household_id, member_id=member.id,
        section_id=section_id, position=position,
    )
    _fill(row, line)
    return row


async def add_line(
    session: AsyncSession, member: HouseholdMember, section_id: UUID, line: LineInput,
    recurring_rule_id: UUID | None = None,
) -> PlanLine:
    section = await _own_section(session, member, section_id)
    checked = await _checked(session, member, section.kind, line)
    last = await session.scalar(
        select(func.max(PlanLine.position)).where(PlanLine.member_id == member.id)
    )
    row = _row(member, section.id, 0 if last is None else last + 1, checked)
    session.add(row)
    await session.flush()
    if recurring_rule_id is not None:
        await _take_over(session, member, recurring_rule_id, section.kind, row)
    return row


async def _take_over(
    session: AsyncSession, member: HouseholdMember, rule_id: UUID, kind: str, row: PlanLine
) -> None:
    """The rule stops, so the plan asks for the payment instead of recording it
    alone. What it already recorded in the line's months belongs to the line."""
    rule, _ = await recurring_rules.pause(session, member, rule_id)
    if not plan_links.takes(kind, row, rule.kind):
        raise plan_links.PlanLineMismatchError
    for movement in await session.scalars(
        select(Transaction).where(
            Transaction.member_id == member.id,
            Transaction.recurring_rule_id == rule_id,
            Transaction.occurred_on >= add_months(row.starts_month, -1),
        )
    ):
        month = plan_links.home_month(row, movement.occurred_on)
        if plan_links.is_active(row, month):
            movement.plan_line_id, movement.plan_month = row.id, month
    await session.flush()


async def own_line(session: AsyncSession, member: HouseholdMember, line_id: UUID) -> PlanLine:
    row = await session.scalar(
        select(PlanLine)
        .where(PlanLine.id == line_id, PlanLine.member_id == member.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if row is None:
        raise NotFoundError
    return row


async def _hand_over(
    session: AsyncSession, old: UUID, new: UUID | None, start: date, end: date | None = None
) -> None:
    """The movements of those months go from one version of a line to another."""
    for model, day in (
        (Transaction, Transaction.occurred_on),
        (CreditCardPurchase, CreditCardPurchase.purchased_on),
    ):
        month = func.coalesce(model.plan_month, func.date_trunc("month", day))
        stmt = update(model).where(model.plan_line_id == old, month >= start)
        if end is not None:
            stmt = stmt.where(month <= end)
        await session.execute(
            stmt.values(plan_line_id=new).execution_options(synchronize_session="fetch")
        )


async def change_line(
    session: AsyncSession, member: HouseholdMember, line_id: UUID, month: date, scope: Scope,
    line: LineInput,
) -> PlanLine:
    """From `month` on, or in `month` alone. The months before never change."""
    row = await own_line(session, member, line_id)
    if not plan_links.is_active(row, month):
        raise PlanMonthsError
    section = await _own_section(session, member, row.section_id)
    only = scope == "only"
    wanted = await _checked(
        session, member, section.kind,
        replace(line, starts_month=month, ends_month=month, months=None) if only
        else replace(line, starts_month=month),
    )
    before = _values(row)
    target = row
    following = add_months(month, 1)
    if only and (row.ends_month is None or row.ends_month >= following):
        rest = replace(before, starts_month=following)
        # Nothing left to repeat: a December bonus that ends this December.
        if _has_a_month(rest):
            tail = _row(member, row.section_id, row.position, rest)
            session.add(tail)
            await session.flush()
            await _hand_over(session, row.id, tail.id, following)
    if row.starts_month < month:
        target = _row(member, row.section_id, row.position, wanted)
        session.add(target)
        await session.flush()
        await _hand_over(session, row.id, target.id, month, month if only else None)
        row.ends_month = add_months(month, -1)
    else:
        _fill(row, wanted)
    await session.flush()
    return target


async def remove_line(
    session: AsyncSession, member: HouseholdMember, line_id: UUID, month: date
) -> None:
    """From `month` on. Its movements of those months stay, without a line."""
    row = await own_line(session, member, line_id)
    if row.starts_month >= month:
        await session.delete(row)
    else:
        await _hand_over(session, row.id, None, month)
        if row.ends_month is None or row.ends_month >= month:
            row.ends_month = add_months(month, -1)
    await session.flush()


async def start(
    session: AsyncSession, member: HouseholdMember, lines: Sequence[StartLine]
) -> None:
    """The first plan, all at once."""
    sections = await ensure_sections(session, member)
    if await list_lines(session, member.id):
        raise PlanExistsError
    by_kind: dict[str, UUID] = {}
    for section in sections:
        by_kind.setdefault(section.kind, section.id)
    for wanted in lines:
        await add_line(
            session, member, by_kind[wanted.kind], wanted.line, wanted.recurring_rule_id
        )


# --- Subcategories --------------------------------------------------------


async def list_subcategories(session: AsyncSession, member: HouseholdMember) -> list[Subcategory]:
    return list(
        await session.scalars(
            select(Subcategory)
            .where(Subcategory.member_id == member.id)
            .order_by(func.lower(Subcategory.name), Subcategory.id)
        )
    )


async def _assert_name_free(
    session: AsyncSession, member: HouseholdMember, category_id: UUID, name: str,
    but: UUID | None = None,
) -> None:
    await _lock(session, member)
    taken = await session.scalar(
        select(Subcategory.id).where(
            Subcategory.member_id == member.id,
            Subcategory.category_id == category_id,
            func.lower(Subcategory.name) == func.lower(name),
            *([] if but is None else [Subcategory.id != but]),
        )
    )
    if taken is not None:
        raise DuplicateSubcategoryError


async def add_subcategory(
    session: AsyncSession, member: HouseholdMember, category_id: UUID, name: str
) -> Subcategory:
    await _category(session, member, category_id)
    await _assert_name_free(session, member, category_id, name)
    subcategory = Subcategory(
        id=new_id(), household_id=member.household_id, member_id=member.id,
        category_id=category_id, name=name,
    )
    session.add(subcategory)
    await session.flush()
    return subcategory


async def rename_subcategory(
    session: AsyncSession, member: HouseholdMember, subcategory_id: UUID, name: str
) -> Subcategory:
    subcategory = await plan_links.own_subcategory(session, member, subcategory_id)
    await _assert_name_free(
        session, member, subcategory.category_id, name, but=subcategory.id
    )
    subcategory.name = name
    await session.flush()
    return subcategory


async def remove_subcategory(
    session: AsyncSession, member: HouseholdMember, subcategory_id: UUID
) -> None:
    """Movements and lines that had it keep their category."""
    await session.delete(await plan_links.own_subcategory(session, member, subcategory_id))
    await session.flush()
