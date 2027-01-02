"""The modules each person sees in the app.

Switching one off only hides it: no figure, permission or record depends on
this, and recurring movements are still created. The one thing that waits is
the notices about it (`services/notices.py`).

A new module is one more line in `MODULES`, with no migration. Moving one to
the other scope changes who decides it.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Literal

from sqlalchemy import func, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.user import User
from family_api.errors import ForbiddenRoleError, NotFoundError

Scope = Literal["personal", "household"]

# In the order the settings list them. Home, the household and the settings
# are not modules: they are always there.
MODULES: Mapping[str, Scope] = {
    "finances": "personal",
    "savings": "personal",
    "debts": "personal",
    "cards": "personal",
    "budgets": "personal",
    "loans": "personal",
    "gym": "personal",
    "travel": "personal",
    "lists": "personal",
    "notes": "personal",
    "pot": "household",
    "chores": "household",
}


@dataclass(frozen=True)
class ModuleState:
    key: str
    scope: Scope
    enabled: bool
    can_edit: bool


def _can_edit(scope: Scope, member: HouseholdMember) -> bool:
    """Each person decides their own modules; an administrator, the household's."""
    return scope == "personal" or member.role == "admin"


async def _owner(
    session: AsyncSession, member: HouseholdMember, scope: Scope
) -> User | Household:
    """Whose list says what is off."""
    if scope == "personal":
        return await session.get_one(User, member.user_id)
    return await session.get_one(Household, member.household_id)


async def list_modules(session: AsyncSession, member: HouseholdMember) -> list[ModuleState]:
    """Without the personal ones for someone whose personal hub is closed."""
    hub_open = (await session.get_one(User, member.user_id)).personal_hub_enabled
    return [
        ModuleState(
            key=key, scope=scope,
            enabled=key not in (await _owner(session, member, scope)).disabled_modules,
            can_edit=_can_edit(scope, member),
        )
        for key, scope in MODULES.items()
        if hub_open or scope != "personal"
    ]


async def switch(
    session: AsyncSession, member: HouseholdMember, key: str, enabled: bool
) -> None:
    scope = MODULES.get(key)
    if scope is None:
        raise NotFoundError
    if scope == "personal" and not (
        await session.get_one(User, member.user_id)
    ).personal_hub_enabled:
        raise NotFoundError
    if not _can_edit(scope, member):
        raise ForbiddenRoleError

    owner = await _owner(session, member, scope)
    model = type(owner)
    # In the database, not on the loaded list: two switches at once both stay.
    without = func.array_remove(model.disabled_modules, key)
    await session.execute(
        update(model)
        .where(model.id == owner.id)
        .values(disabled_modules=without if enabled else func.array_append(without, key))
        .execution_options(synchronize_session=False)
    )
    await session.refresh(owner, ["disabled_modules"])


async def disabled_for(session: AsyncSession, member: HouseholdMember) -> set[str]:
    return {m.key for m in await list_modules(session, member) if not m.enabled}
