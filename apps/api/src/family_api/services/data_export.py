"""Everything Orbit keeps about one person, as a file they can open anywhere.

Their own data, and the shared records their household already shows them. Never
what another member keeps, whatever level they chose: that is theirs to hand out.
"""

import asyncio
from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.config import get_settings
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.seeded import VisibilitySetting
from family_api.db.models.user import User
from family_api.periods import today_in
from family_api.ratelimit import check_rate_limit
from family_api.services import export_labels as labels
from family_api.services.export_finances import finance_sheets
from family_api.services.export_hub import country_names, hub_sheets
from family_api.services.export_shared import shared_sheets
from family_api.services.household_move import last_membership
from family_api.services.households import DEFAULT_VISIBILITY
from family_api.services.workbook import Sheet, Value, render

__all__ = ["EXPORTED", "LEFT_OUT", "MAX_PER_HOUR", "DataFile", "country_names", "export_data"]

MAX_PER_HOUR = 5

# A new table goes here or in `LEFT_OUT`: a test checks.
EXPORTED = frozenset({
    "users", "households", "household_members", "visibility_settings", "categories",
    "transactions", "transaction_categories", "recurring_rules", "recurring_rule_categories",
    "category_budgets", "plan_sections", "plan_lines", "subcategories",
    "credit_cards", "credit_card_purchases", "credit_card_payments", "credit_card_statements",
    "debts", "debt_payments", "savings_goals", "savings_entries",
    "gym_settings", "gym_custom_exercises", "gym_routines", "gym_routine_exercises",
    "gym_routine_sets", "gym_sessions", "gym_session_exercises", "gym_sets",
    "travel_places", "lists", "list_items", "areas", "notes",
    "contribution_periods", "contribution_pledges", "contributions", "household_expenses",
    "member_loans", "member_loan_payments",
    "chores", "chore_assignments", "member_absences", "effort_adjustments",
})
LEFT_OUT = {
    "refresh_tokens": "opens the account",
    "password_reset_tokens": "opens the account",
    "invite_codes": "opens the household",
    "notice_log": "which emails were already sent: says nothing the rest does not",
    "chore_cycles": "how the household's chores were dealt, not about one person",
    "chore_cycle_views": "whether a notice was closed",
}


@dataclass(frozen=True)
class DataFile:
    name: str
    content: bytes


async def _profile(
    session: AsyncSession, user: User, member: HouseholdMember | None, home: Household | None,
    today: date,
) -> Sheet:
    rows: list[tuple[str, Value]] = [
        ("Nombre", user.display_name),
        ("Correo", user.email),
        ("Fecha de nacimiento", user.birth_date),
        ("Foto de perfil", user.photo_url is not None),
        ("Avisos por correo", user.notice_emails_enabled),
    ]
    if member is not None and home is not None:
        stored = {
            row.module: row.level
            for row in await session.scalars(
                select(VisibilitySetting).where(VisibilitySetting.member_id == member.id)
            )
        }
        rows += [
            ("Hogar" if member.status == "active" else "Último hogar", home.name),
            ("Rol", labels.ROLE[member.role]),
            ("Parentesco", member.relationship),
            ("Moneda", home.currency),
            *(
                (f"{name}: quién los ve", labels.VISIBILITY[stored.get(module, default)])
                for module, default in DEFAULT_VISIBILITY.items()
                for name in (labels.VISIBILITY_MODULE[module],)
            ),
        ]
    rows.append(("Descargado el", today))
    return Sheet("Perfil", ("Dato", "Valor"), rows)


async def export_data(session: AsyncSession, user: User) -> DataFile:
    check_rate_limit(f"data-export:{user.id}", MAX_PER_HOUR, 3600)
    # What is theirs hangs from the last one they took up, even after leaving it.
    member = await last_membership(session, user.id)
    home = None if member is None else await session.get_one(Household, member.household_id)
    timezone = get_settings().default_timezone if home is None else home.timezone
    today = today_in(timezone)
    sheets = [await _profile(session, user, member, home, today)]
    if member is not None and home is not None:
        mine = (await session.scalars(
            select(HouseholdMember.id).where(HouseholdMember.user_id == user.id)
        )).all()
        found = [
            *await finance_sheets(session, member, home.currency, timezone),
            *await hub_sheets(session, member, home.currency, timezone),
            *await shared_sheets(session, mine, home.id if member.status == "active" else None),
        ]
        sheets += [sheet for sheet in found if sheet.rows]
    # Years of movements take a while to write; nobody else has to wait for them.
    content = await asyncio.to_thread(render, sheets)
    return DataFile(f"orbit-mis-datos-{today.isoformat()}.xlsx", content)
