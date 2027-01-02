"""Moving to another household with an invitation (FR-M1-02).

What is personal goes along, what is shared stays, and nobody else's records
change.
"""

import asyncio
from datetime import date
from typing import Any
from uuid import UUID

import pytest
import pytest_asyncio
from httpx import AsyncClient, Response
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.config import get_settings
from family_api.db.base import Base
from family_api.db.models.budget import CategoryBudget
from family_api.db.models.credit_card import CreditCard, CreditCardPayment, CreditCardPurchase
from family_api.db.models.gym import GymRoutine, GymRoutineExercise, GymSettings
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.lists import MemberList
from family_api.db.models.notice import NoticeLog
from family_api.db.models.plan import PlanLine, PlanSection, Subcategory
from family_api.db.models.recurring import RecurringRule, RecurringRuleCategory
from family_api.db.models.seeded import Category
from family_api.db.models.transaction import Transaction
from family_api.db.models.travel import TravelPlace
from family_api.db.models.user import User
from family_api.db.session import engine_for, session_factory_for
from family_api.ids import new_id
from family_api.services import household_move
from family_api.services.households import create_household
from family_api.services.invites import issue_invite, redeem_invite
from tests.note_samples import doc, mention, p

API = "/api/v1"
TODAY = date.today()
Headers = dict[str, str]


class World:
    """Daniel runs one household with Papá; Ana runs another on her own."""

    def __init__(self, client: AsyncClient, session: AsyncSession) -> None:
        self.client, self.session = client, session
        self.daniel: Headers = {}
        self.papa: Headers = {}
        self.ana: Headers = {}

    async def call(self, method: str, path: str, who: Headers, body: Any = None) -> Response:
        # Each request starts from what the database holds, as in production.
        self.session.expire_all()
        return await self.client.request(method, f"{API}{path}", headers=who, json=body)

    async def ok(self, method: str, path: str, who: Headers, body: Any = None) -> Any:
        response = await self.call(method, path, who, body)
        assert response.is_success, response.text
        return response.json() if response.content else None

    async def register(self, name: str) -> Headers:
        body = {
            "email": f"{name}@move.example.com", "password": "correct-horse-battery",
            "display_name": name,
        }
        token = (await self.ok("POST", "/auth/register", {}, body))["access_token"]
        return {"Authorization": f"Bearer {token}"}

    async def invite(self, admin: Headers, role: str = "adult") -> str:
        path = "/households/current/invites"
        code: str = (await self.ok("POST", path, admin, {"role_granted": role}))["code"]
        return code

    async def join(self, who: Headers, admin: Headers, **extra: Any) -> Response:
        code = await self.invite(admin)
        return await self.call("POST", "/households/join", who, {"code": code, **extra})

    async def move(self, who: Headers, admin: Headers) -> None:
        response = await self.join(who, admin, move=True)
        assert response.status_code == 201, response.text

    async def preview(self, who: Headers, admin: Headers) -> Any:
        code = await self.invite(admin)
        return await self.ok("POST", "/households/join/preview", who, {"code": code})

    async def member_id(self, who: Headers) -> str:
        found: str = (await self.ok("GET", "/households/current", who))["my_member_id"]
        return found

    async def category(self, who: Headers, name: str) -> str:
        rows = await self.ok("GET", "/categories?kind=expense&include_archived=true", who)
        found: str = next(c["id"] for c in rows if c["name"] == name)
        return found

    async def spend(self, who: Headers, category: str, amount: int, name: str) -> Any:
        body = {
            "kind": "expense", "category_ids": [await self.category(who, category)],
            "amount_minor": amount, "occurred_on": TODAY.isoformat(), "name": name,
        }
        return await self.ok("POST", "/me/transactions", who, body)

    async def movements(self, who: Headers) -> list[tuple[str | None, int, str]]:
        rows = (await self.ok("GET", "/me/transactions?limit=100", who))["items"]
        return sorted(
            (r["name"] or "", r["amount_minor"], r["categories"][0]["name"]) for r in rows
        )

    async def pay_into_the_pot(self, admin: Headers, who: Headers) -> str:
        period = await self.ok("POST", "/contribution-periods", admin, {
            "period_month": TODAY.replace(day=1).isoformat(), "goal_amount_minor": 1_000_000,
        })
        await self.ok(
            "POST", f"/contribution-periods/{period['id']}/contributions", who,
            {"amount_minor": 300_000, "paid_on": TODAY.isoformat()},
        )
        found: str = period["id"]
        return found

    async def remove(self, admin: Headers, member_id: str) -> None:
        await self.ok("DELETE", f"/households/current/members/{member_id}", admin)


@pytest_asyncio.fixture
async def world(client: AsyncClient, db_session: AsyncSession) -> World:
    world = World(client, db_session)
    world.daniel = await world.register("daniel")
    world.papa = await world.register("papa")
    world.ana = await world.register("ana")
    await world.ok("POST", "/households", world.daniel, {"name": "Familia"})
    await world.ok("POST", "/households", world.ana, {"name": "Casa de Ana"})
    assert (await world.join(world.papa, world.daniel)).status_code == 201
    return world


async def _misplaced(session: AsyncSession) -> list[str]:
    """Rows whose member or category belongs to another household."""
    found = []
    for table in Base.metadata.sorted_tables:
        if "household_id" not in table.c:
            continue
        for column in table.c:
            for key in column.foreign_keys:
                target = key.column.table.name
                if target == "households" or "household_id" not in key.column.table.c:
                    continue
                count = await session.scalar(text(
                    f"SELECT count(*) FROM {table.name} a JOIN {target} b"
                    f" ON b.id = a.{column.name} WHERE a.household_id <> b.household_id"
                ))
                if count:
                    found.append(f"{table.name}.{column.name}")
    return found


def test_every_table_with_an_owner_is_sorted_into_goes_or_stays() -> None:
    """A new table must say whether it travels, or its rows would be lost."""
    owned = {
        table.name for table in Base.metadata.sorted_tables
        if "household_id" in table.c and table.name not in ("household_members",)
    }
    goes = {model.__tablename__ for model in household_move.PERSONAL} | {
        child.__tablename__ for child, _ in household_move.PARTS
    }
    assert goes | household_move.STAYS == owned
    assert not goes & household_move.STAYS


@pytest.mark.asyncio
async def test_what_is_personal_goes_along(world: World) -> None:
    ana = world.ana
    await world.ok("POST", "/categories", ana, {"kind": "expense", "name": "Mascotas"})
    await world.ok("POST", "/categories", ana, {"kind": "expense", "name": "Plantas"})
    await world.spend(ana, "Mascotas", 50_000, "Veterinario")
    await world.spend(ana, "Comida", 20_000, "Almuerzo")
    goal = await world.ok(
        "POST", "/me/savings-goals", ana, {"name": "Viaje", "target_amount_minor": 900_000}
    )
    for kind, amount in (("deposit", 100_000), ("withdrawal", 40_000)):
        await world.ok("POST", f"/me/savings-goals/{goal['id']}/entries", ana, {
            "kind": kind, "amount_minor": amount, "occurred_on": TODAY.isoformat(),
        })
    debt = await world.ok("POST", "/me/debts", ana, {
        "creditor_type": "bank", "creditor_label": "Banco", "name": "Carro",
        "principal_minor": 500_000,
    })
    await world.ok("POST", f"/me/debts/{debt['id']}/payments", ana, {
        "amount_minor": 100_000, "paid_on": TODAY.isoformat(),
    })
    before = await world.movements(ana)
    assert len(before) >= 3

    await world.move(ana, world.daniel)

    home = await world.ok("GET", "/households/current", ana)
    assert (home["name"], home["my_role"]) == ("Familia", "adult")
    assert await world.movements(ana) == before
    [saved] = await world.ok("GET", "/me/savings-goals", ana)
    assert saved["balance_minor"] == 60_000
    [owed] = await world.ok("GET", "/me/debts", ana)
    assert owed["outstanding_minor"] == 400_000
    names = [c["name"] for c in await world.ok("GET", "/categories?kind=expense", world.daniel)]
    assert names.count("Comida") == names.count("Mascotas") == 1
    assert "Plantas" not in names, "an unused category says something about its owner"
    assert await _misplaced(world.session) == []


@pytest.mark.asyncio
async def test_a_category_written_in_other_capitals_is_the_same_one(world: World) -> None:
    await world.ok("POST", "/categories", world.daniel, {"kind": "expense", "name": "mascotas"})
    await world.ok("POST", "/categories", world.ana, {"kind": "expense", "name": "Mascotas"})
    await world.spend(world.ana, "Mascotas", 50_000, "Veterinario")
    await world.move(world.ana, world.daniel)
    assert await world.movements(world.ana) == [("Veterinario", 50_000, "mascotas")]


@pytest.mark.asyncio
async def test_two_categories_never_become_one(world: World) -> None:
    """Merged, a movement with both would hold the same category twice."""
    await world.ok("POST", "/categories", world.daniel, {"kind": "expense", "name": "MASCOTAS"})
    await world.ok("POST", "/categories", world.ana, {"kind": "expense", "name": "Mascotas"})
    home = await world.session.scalar(
        select(Household.id).where(Household.name == "Casa de Ana")
    )
    world.session.add(
        Category(id=new_id(), household_id=home, kind="expense", name="mascotas")
    )
    await world.session.flush()
    both = [await world.category(world.ana, name) for name in ("Mascotas", "mascotas")]
    await world.ok("POST", "/me/transactions", world.ana, {
        "kind": "expense", "category_ids": both, "amount_minor": 1_000,
        "occurred_on": TODAY.isoformat(),
    })
    await world.move(world.ana, world.daniel)
    [row] = (await world.ok("GET", "/me/transactions", world.ana))["items"]
    assert len({c["name"] for c in row["categories"]}) == 2


@pytest.mark.asyncio
async def test_what_is_shared_stays_and_its_cost_is_copied(world: World) -> None:
    period = await world.pay_into_the_pot(world.daniel, world.papa)
    await world.ok("POST", "/household-expenses", world.papa, {
        "category_id": await world.category(world.papa, "Comida"), "amount_minor": 80_000,
        "name": "Mercado", "occurred_on": TODAY.isoformat(), "funding": "member",
    })
    shared = ["/household-expenses", "/household-expenses/pot", f"/contribution-periods/{period}"]
    before = [await world.ok("GET", path, world.daniel) for path in shared]
    mine = await world.movements(world.papa)
    assert len(mine) == 2

    await world.move(world.papa, world.ana)

    assert [await world.ok("GET", path, world.daniel) for path in shared] == before
    assert await world.movements(world.papa) == mine
    rows = (await world.ok("GET", "/me/transactions", world.papa))["items"]
    assert {row["source"] for row in rows} == {"manual"}
    assert await _misplaced(world.session) == []


@pytest.mark.asyncio
async def test_coming_back_does_not_count_the_shared_cost_twice(world: World) -> None:
    await world.pay_into_the_pot(world.daniel, world.papa)
    await world.spend(world.papa, "Comida", 20_000, "Almuerzo")
    before = await world.movements(world.papa)
    for admin in (world.ana, world.daniel, world.ana, world.daniel):
        await world.move(world.papa, admin)
        assert await world.movements(world.papa) == before
    # One membership for each household, taken up again.
    user_id = (await world.ok("GET", "/auth/me", world.papa))["id"]
    memberships = await world.session.scalar(
        select(func.count()).select_from(HouseholdMember)
        .where(HouseholdMember.user_id == user_id)
    )
    assert memberships == 2
    assert await _misplaced(world.session) == []


@pytest.mark.asyncio
async def test_everything_arrives_private(world: World) -> None:
    levels = {"income": "public", "expenses": "public", "savings": "public", "debts": "public"}
    await world.ok("PUT", "/me/visibility", world.ana, levels)
    await world.move(world.ana, world.daniel)
    now = await world.ok("GET", "/me/visibility", world.ana)
    assert {module: now[module] for module in levels} == dict.fromkeys(levels, "private")


@pytest.mark.asyncio
async def test_without_confirming_nothing_moves(world: World) -> None:
    response = await world.join(world.ana, world.daniel)
    assert (response.status_code, response.json()["type"]) == (409, "already_in_household")
    assert (await world.ok("GET", "/households/current", world.ana))["name"] == "Casa de Ana"


@pytest.mark.asyncio
async def test_the_code_of_your_own_household_is_refused(world: World) -> None:
    response = await world.join(world.papa, world.daniel, move=True)
    assert (response.status_code, response.json()["type"]) == (409, "already_in_household")
    preview = await world.preview(world.papa, world.daniel)
    assert preview["blocked_by"]["type"] == "already_in_household"


@pytest.mark.asyncio
async def test_the_only_administrator_names_another_first(world: World) -> None:
    response = await world.join(world.daniel, world.ana, move=True)
    assert (response.status_code, response.json()["type"]) == (409, "last_admin")

    papa = await world.member_id(world.papa)
    await world.ok("PATCH", f"/households/current/members/{papa}", world.daniel, {"role": "admin"})
    await world.move(world.daniel, world.ana)


@pytest.mark.asyncio
async def test_an_open_family_loan_holds_the_move(world: World) -> None:
    loan = await world.ok("POST", "/loans", world.papa, {
        "lender_member_id": await world.member_id(world.papa),
        "borrower_member_id": await world.member_id(world.daniel),
        "amount_minor": 70_000, "lent_on": TODAY.isoformat(),
    })
    response = await world.join(world.papa, world.ana, move=True)
    assert (response.status_code, response.json()["type"]) == (409, "open_family_loan")

    await world.ok("DELETE", f"/loans/{loan['id']}", world.papa)
    before = await world.movements(world.papa)
    await world.move(world.papa, world.ana)
    assert await world.movements(world.papa) == before


@pytest.mark.asyncio
async def test_another_currency_holds_the_move(world: World) -> None:
    eva = await world.register("eva")
    await world.ok("POST", "/households", eva, {"name": "Casa de Eva", "currency": "USD"})
    response = await world.join(eva, world.daniel, move=True)
    assert (response.status_code, response.json()["type"]) == (409, "currency_mismatch")
    preview = await world.preview(eva, world.daniel)
    assert preview["blocked_by"]["type"] == "currency_mismatch"


@pytest.mark.asyncio
async def test_a_household_left_empty_closes(world: World) -> None:
    pending = await world.invite(world.ana)
    await world.move(world.ana, world.daniel)
    eva = await world.register("eva")
    response = await world.call("POST", "/households/join", eva, {"code": pending})
    assert (response.status_code, response.json()["type"]) == (400, "invite_revoked")


@pytest.mark.asyncio
async def test_the_preview_says_what_goes_and_changes_nothing(world: World) -> None:
    await world.ok("POST", "/categories", world.ana, {"kind": "expense", "name": "Mascotas"})
    await world.spend(world.ana, "Mascotas", 50_000, "Veterinario")
    await world.pay_into_the_pot(world.ana, world.ana)

    preview = await world.preview(world.ana, world.daniel)

    assert preview["household_name"] == "Familia"
    assert preview["current_household_name"] == "Casa de Ana"
    assert preview["moves"] is True
    assert preview["closes_current"] is True
    assert preview["blocked_by"] is None
    assert preview["new_categories"] == ["Mascotas"]
    assert preview["goes"]["movements"] == 2
    assert preview["goes"]["credit_cards"] == 0
    assert (await world.ok("GET", "/households/current", world.ana))["name"] == "Casa de Ana"
    assert await world.session.scalar(
        select(func.count()).select_from(Transaction)
    ) == 2


@pytest.mark.asyncio
async def test_the_preview_for_someone_with_no_household(world: World) -> None:
    eva = await world.register("eva")
    preview = await world.preview(eva, world.daniel)
    assert preview["moves"] is False
    assert preview["current_household_name"] is None
    assert preview["blocked_by"] is None


@pytest.mark.asyncio
async def test_the_preview_of_a_bad_code(world: World) -> None:
    response = await world.call(
        "POST", "/households/join/preview", world.ana, {"code": "ZZZZZZZZ"}
    )
    assert (response.status_code, response.json()["type"]) == (400, "invite_not_found")


@pytest.mark.asyncio
async def test_someone_removed_comes_back_as_they_were(world: World) -> None:
    await world.spend(world.papa, "Comida", 20_000, "Almuerzo")
    papa = await world.member_id(world.papa)
    before = await world.movements(world.papa)
    await world.remove(world.daniel, papa)

    assert (await world.join(world.papa, world.daniel)).status_code == 201

    assert await world.member_id(world.papa) == papa
    assert await world.movements(world.papa) == before


@pytest.mark.asyncio
async def test_someone_removed_starts_a_household_with_what_is_theirs(world: World) -> None:
    await world.spend(world.papa, "Comida", 20_000, "Almuerzo")
    before = await world.movements(world.papa)
    await world.remove(world.daniel, await world.member_id(world.papa))

    await world.ok("POST", "/households", world.papa, {"name": "Mi casa"})

    assert await world.movements(world.papa) == before
    assert await _misplaced(world.session) == []


@pytest.mark.asyncio
async def test_someone_removed_confirms_before_moving_elsewhere(world: World) -> None:
    await world.remove(world.daniel, await world.member_id(world.papa))
    response = await world.join(world.papa, world.ana)
    assert (response.status_code, response.json()["type"]) == (409, "move_unconfirmed")
    assert (await world.preview(world.papa, world.ana))["moves"] is True
    await world.move(world.papa, world.ana)


@pytest.mark.asyncio
async def test_coming_back_mid_cycle_deals_no_chore_twice(world: World) -> None:
    [chore, *_] = await world.ok("GET", "/chores", world.daniel)
    await world.ok("PATCH", f"/chores/{chore['id']}", world.daniel, {"applies_to_all": True})
    await world.ok("POST", "/chore-cycles", world.daniel, {
        "starts_on": TODAY.isoformat(), "ends_on": TODAY.isoformat(),
    })
    papa = await world.member_id(world.papa)
    await world.remove(world.daniel, papa)
    await world.join(world.papa, world.daniel)
    cycle = await world.ok("GET", "/chore-cycles/current", world.daniel)
    his = [
        a for a in cycle["assignments"]
        if a["member_id"] == papa and a["chore_id"] == chore["id"]
    ]
    assert len(his) <= 1


@pytest.mark.asyncio
async def test_two_people_trading_households_at_once() -> None:
    """Each waits for the other's household: locked in no order, one would fail."""
    engine = engine_for(get_settings().test_database_url)
    factory = session_factory_for(engine)
    users, codes = [], []
    try:
        async with factory() as session:
            for i in range(2):
                user = User(
                    id=new_id(), email=f"trade{i}@move.example.com", password_hash="x",
                    display_name="Trade",
                )
                session.add(user)
                await session.flush()
                _, member = await create_household(session, user, f"Trade {i}")
                users.append(user.id)
                codes.append((await issue_invite(session, member, "admin")).code)
            await session.commit()

        async def trade(i: int) -> str:
            async with factory() as session:
                user = await session.get(User, users[i])
                assert user is not None
                try:
                    await redeem_invite(session, user, codes[1 - i], move=True)
                    await session.commit()
                    return "moved"
                except Exception as error:
                    await session.rollback()
                    return type(error).__name__

        results = await asyncio.wait_for(asyncio.gather(trade(0), trade(1)), 20)
        # The first to leave closes their household and its invitation with it.
        assert sorted(results) in (["InviteRevokedError", "moved"], ["moved", "moved"])
    finally:
        async with factory() as session:
            households = "SELECT id FROM households WHERE name LIKE 'Trade _'"
            for table in (
                "visibility_settings", "invite_codes", "chores", "household_members", "categories",
            ):
                await session.execute(
                    text(f"DELETE FROM {table} WHERE household_id IN ({households})")
                )
            await session.execute(text("DELETE FROM households WHERE name LIKE 'Trade _'"))
            await session.execute(
                text("DELETE FROM users WHERE email LIKE 'trade_@move.example.com'")
            )
            await session.commit()
        await engine.dispose()


@pytest.mark.asyncio
async def test_nothing_personal_is_left_behind_in_any_module(world: World) -> None:
    session = world.session
    member = await session.get_one(HouseholdMember, UUID(await world.member_id(world.ana)))
    food = UUID(await world.category(world.ana, "Comida"))
    own = {"household_id": member.household_id, "member_id": member.id}
    part = {"household_id": member.household_id}
    rule, card, section, line, sub, routine = (new_id() for _ in range(6))
    month = TODAY.replace(day=1)
    for rows in (
        [
            RecurringRule(
                id=rule, kind="expense", amount_minor=1, payment_method="cash",
                frequency="monthly", starts_on=TODAY, next_on=TODAY, **own,
            ),
            CreditCard(
                id=card, nickname="Visa", bank_label="Banco", credit_limit_minor=1_000_000,
                interest_rate_monthly_pct=2, minimum_payment_pct=5, statement_cutoff_day=10,
                payment_due_days=15, **own,
            ),
            CategoryBudget(id=new_id(), category_id=food, amount_minor=5, **own),
            PlanSection(id=section, kind="spend", name="Gastos", position=0, **own),
            Subcategory(id=sub, category_id=food, name="Mercado", **own),
            GymSettings(id=new_id(), weight_unit="kg", **own),
            GymRoutine(id=routine, name="Pierna", **own),
            TravelPlace(id=new_id(), status="visited", country_code="JP", **own),
            MemberList(id=new_id(), name="Compras", kind="buy", icon="cart", position=0, **own),
            NoticeLog(id=new_id(), notice_key="k", stage="soon", **own),
        ],
        [
            RecurringRuleCategory(rule_id=rule, category_id=food, position=0),
            CreditCardPurchase(
                id=new_id(), card_id=card, category_id=food, description="Mercado", amount_minor=9,
                purchased_on=TODAY, subcategory_id=sub, **part,
            ),
            CreditCardPayment(id=new_id(), card_id=card, amount_minor=1, paid_on=TODAY, **part),
            PlanLine(
                id=line, section_id=section, name="Mercado", amount_minor=7, category_id=food,
                subcategory_id=sub, starts_month=month, position=0, **own,
            ),
            GymRoutineExercise(
                id=new_id(), routine_id=routine, position=0, exercise_key="squat", sets=3, **own,
            ),
        ],
    ):
        session.add_all(rows)
        await session.flush()
    old, held = member.id, {}
    for model in household_move.PERSONAL:
        held[model] = await session.scalar(
            select(func.count()).select_from(model).where(model.member_id == old)
        )

    await world.move(world.ana, world.daniel)

    new = UUID(await world.member_id(world.ana))
    for model, count in held.items():
        for who, expected in ((old, 0), (new, count)):
            found = await session.scalar(
                select(func.count()).select_from(model).where(model.member_id == who)
            )
            assert found == expected, model.__tablename__
    theirs = UUID(await world.category(world.daniel, "Comida"))
    assert await session.scalar(
        select(RecurringRuleCategory.category_id).where(RecurringRuleCategory.rule_id == rule)
    ) == theirs
    assert await _misplaced(session) == []


@pytest.mark.asyncio
async def test_lists_go_along_with_their_things_and_their_expense(world: World) -> None:
    lists = "/me/hub/lists"
    mine = await world.ok(
        "POST", lists, world.ana, {"name": "Compras", "kind": "buy", "icon": "cart"}
    )
    [item, _] = await world.ok(
        "POST", f"{lists}/{mine['id']}/items", world.ana,
        {"items": [{"name": "Lámpara", "price_minor": 89_000}, {"name": "Cable"}]},
    )
    spent = await world.spend(world.ana, "Comida", 89_000, "Lámpara")
    await world.ok(
        "PATCH", f"{lists}/{mine['id']}/items/{item['id']}", world.ana,
        {"status": "done", "transaction_id": spent["id"]},
    )
    before = await world.ok("GET", lists, world.ana)
    assert before[0]["items"][0]["transaction_id"] == spent["id"]
    assert (await world.preview(world.ana, world.daniel))["goes"]["lists"] == 1

    await world.move(world.ana, world.daniel)

    assert await world.ok("GET", lists, world.ana) == before
    assert await world.ok("GET", lists, world.daniel) == []
    assert await _misplaced(world.session) == []


@pytest.mark.asyncio
async def test_a_plan_follows_the_copy_and_comes_back_with_it(world: World) -> None:
    await world.pay_into_the_pot(world.daniel, world.papa)
    original = await world.session.scalar(
        select(Transaction).where(Transaction.source == "contribution")
    )
    assert original is not None
    original.plan_month = TODAY.replace(day=1)
    await world.session.flush()

    for admin, source in ((world.ana, "manual"), (world.daniel, "contribution")):
        await world.move(world.papa, admin)
        planned = (await world.session.scalars(
            select(Transaction.source).where(Transaction.plan_month.is_not(None))
        )).all()
        assert list(planned) == [source]


@pytest.mark.asyncio
async def test_the_whole_tree_of_notes_goes_along(world: World) -> None:
    areas, notes, ana = "/me/hub/areas", "/me/hub/notes", world.ana

    async def add(title: str, **body: Any) -> Any:
        return (await world.ok("POST", notes, ana, {"title": title, **body}))["note"]

    area = await world.ok("POST", areas, ana, {"name": "Recetas", "icon": "fork-knife"})
    top = await add("Cenas", area_id=area["id"])
    child = await add("Pasta", parent_id=top["id"], content=doc(p(mention(top["id"]))))
    gone = await add("Vieja", parent_id=child["id"])
    await world.ok("DELETE", f"{notes}/{gone['id']}", ana)
    paths = [areas, notes, f"{notes}/trash", *(f"{notes}/{n['id']}" for n in (top, child))]
    before = [await world.ok("GET", path, ana) for path in paths]
    goes = (await world.preview(ana, world.daniel))["goes"]
    assert (goes["areas"], goes["notes"]) == (1, 2)

    await world.move(ana, world.daniel)

    assert [await world.ok("GET", path, ana) for path in paths] == before
    for path in paths[:3]:
        assert await world.ok("GET", path, world.daniel) == []
    back = await world.ok("POST", f"{notes}/{gone['id']}/restore", ana)
    assert back["note"]["parent_id"] == child["id"]
    assert await _misplaced(world.session) == []
