"""Downloading your own data.

The file has everything a person keeps in Orbit and what their household already
shows them. It never has what another member keeps to themselves, nor anything
that opens an account.
"""

from collections.abc import Iterator
from datetime import UTC, date, datetime
from decimal import Decimal
from io import BytesIO
from typing import Any
from uuid import UUID

import pytest
from httpx import AsyncClient
from openpyxl import load_workbook
from sqlalchemy import select, update

from family_api.db.base import Base
from family_api.db.models.areas import Area
from family_api.db.models.budget import CategoryBudget
from family_api.db.models.chore import ChoreAssignment
from family_api.db.models.credit_card import (
    CreditCard,
    CreditCardPayment,
    CreditCardPurchase,
    CreditCardStatement,
)
from family_api.db.models.gym import (
    GymCustomExercise,
    GymRoutine,
    GymRoutineExercise,
    GymRoutineSet,
    GymSession,
    GymSessionExercise,
    GymSet,
    GymSettings,
)
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.lists import ListItem, MemberList
from family_api.db.models.notes import Note
from family_api.db.models.plan import PlanLine, PlanSection, Subcategory
from family_api.db.models.recurring import RecurringRule, RecurringRuleCategory
from family_api.db.models.travel import TravelPlace
from family_api.db.models.user import RefreshToken, User
from family_api.ids import new_id
from family_api.services import data_export
from tests.note_samples import details, doc, mention, node, p, row

from .test_household_move import TODAY, Headers, World, world

__all__ = ["world"]

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
Book = dict[str, list[dict[str, Any]]]


async def _download(world: World, who: Headers) -> Book:
    response = await world.call("GET", "/me/export", who)
    assert response.status_code == 200, response.text
    return _read(response.content)


def _read(content: bytes) -> Book:
    book: Book = {}
    for sheet in load_workbook(BytesIO(content)):
        head, *rows = sheet.iter_rows(values_only=True)
        book[sheet.title] = [dict(zip(head, row, strict=True)) for row in rows]
    return book


def _texts(book: Book) -> Iterator[str]:
    for name, rows in book.items():
        yield name
        for record in rows:
            yield from (str(value) for pair in record.items() for value in pair)


def _profile(book: Book) -> dict[str, Any]:
    return {row["Dato"]: row["Valor"] for row in book["Perfil"]}


async def _lend(world: World, lender: Headers, borrower: Headers, note: str) -> Any:
    return await world.ok("POST", "/loans", lender, {
        "lender_member_id": await world.member_id(lender),
        "borrower_member_id": await world.member_id(borrower),
        "amount_minor": 70_000, "lent_on": TODAY.isoformat(), "note": note,
    })


@pytest.mark.asyncio
async def test_it_asks_for_a_session(client: AsyncClient) -> None:
    assert (await client.get("/api/v1/me/export")).status_code == 401


@pytest.mark.asyncio
async def test_it_is_a_spreadsheet_nobody_keeps_a_copy_of(world: World) -> None:
    response = await world.call("GET", "/me/export", world.daniel)
    assert response.headers["content-type"] == XLSX
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["content-disposition"] == (
        f'attachment; filename="orbit-mis-datos-{TODAY.isoformat()}.xlsx"'
    )


@pytest.mark.asyncio
async def test_the_profile_says_who_and_where(world: World) -> None:
    profile = _profile(await _download(world, world.papa))
    assert profile["Nombre"] == "papa"
    assert profile["Correo"] == "papa@move.example.com"
    assert (profile["Hogar"], profile["Rol"]) == ("Familia", "Adulto")
    assert profile["Moneda"] == "COP"
    assert profile["Ingresos: quién los ve"] in ("Privado", "Resumen", "Público")


@pytest.mark.asyncio
async def test_someone_without_a_household_gets_their_profile(world: World) -> None:
    nadie = await world.register("nadie")
    book = await _download(world, nadie)
    assert list(book) == ["Perfil"]
    assert _profile(book)["Correo"] == "nadie@move.example.com"


async def fill_every_module(world: World, ana: Headers) -> None:
    """Something of theirs in each personal module."""
    session = world.session
    member = await session.get_one(HouseholdMember, UUID(await world.member_id(ana)))
    food = UUID(await world.category(ana, "Comida"))
    own = {"household_id": member.household_id, "member_id": member.id}
    part = {"household_id": member.household_id}
    ids = [new_id() for _ in range(12)]
    rule, card, section, sub, routine, line, workout, done, own_exercise, listed, area, _ = ids
    month = TODAY.replace(day=1)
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
    for rows in (
        [
            RecurringRule(
                id=rule, kind="expense", amount_minor=30_000, name="Internet",
                payment_method="nequi", frequency="monthly", starts_on=TODAY, next_on=TODAY, **own,
            ),
            CreditCard(
                id=card, nickname="Visa", bank_label="Banco", credit_limit_minor=1_000_000,
                interest_rate_monthly_pct=2, minimum_payment_pct=5, statement_cutoff_day=10,
                payment_due_days=15, last_four="1234", **own,
            ),
            CategoryBudget(id=new_id(), category_id=food, amount_minor=5_000, **own),
            PlanSection(id=section, kind="spend", name="Gastos", position=0, **own),
            Subcategory(id=sub, category_id=food, name="Mercado", **own),
            GymSettings(id=new_id(), weight_unit="kg", **own),
            GymCustomExercise(
                id=own_exercise, name="Remo con mochila", primary_muscle="lats",
                secondary_muscles=["biceps"], equipment="other", measure="reps", **own,
            ),
            GymRoutine(id=routine, name="Pierna", weekday=1, **own),
            TravelPlace(
                id=new_id(), status="visited", country_code="JP", city="Kioto", year=2020, **own
            ),
            MemberList(id=listed, name="Compras", kind="buy", icon="cart", position=0, **own),
            Area(id=area, name="Universidad", icon="graduation-cap", position=0, **own),
        ],
        [
            RecurringRuleCategory(rule_id=rule, category_id=food, position=0),
            CreditCardPurchase(
                id=new_id(), card_id=card, category_id=food, description="Nevera",
                amount_minor=900_000, purchased_on=TODAY, **part,
            ),
            CreditCardPayment(
                id=new_id(), card_id=card, amount_minor=50_000, paid_on=TODAY, **part
            ),
            CreditCardStatement(
                id=new_id(), card_id=card, cycle_starts_on=date(2026, 1, 1),
                cycle_ends_on=date(2099, 1, 31), opening_balance_minor=0,
                purchases_total_minor=0, installments_due_minor=0, interest_charged_minor=0,
                payments_total_minor=0, closing_balance_minor=77_000, minimum_payment_minor=7_000,
                payment_due_on=date(2099, 2, 15), **part,
            ),
            PlanLine(
                id=new_id(), section_id=section, name="Mercado del mes", amount_minor=7_000,
                category_id=food, subcategory_id=sub, starts_month=month, position=0, **own,
            ),
            GymRoutineExercise(
                id=line, routine_id=routine, position=0, custom_exercise_id=own_exercise,
                sets=1, **own,
            ),
            GymSession(
                id=workout, name="Pierna", routine_id=routine, performed_on=TODAY, revision=1,
                started_at=datetime.now(UTC), finished_at=datetime.now(UTC), **own,
            ),
            ListItem(id=new_id(), list_id=listed, name="Lámpara", price_minor=89_000),
            Note(
                id=new_id(), title="Redes", content=doc("Capas"), area_id=area, position=0,
                pinned=True, **own,
            ),
        ],
        [
            GymRoutineSet(
                id=new_id(), routine_exercise_id=line, position=0, kind="working",
                target_min=8, target_max=12, weight_g=20_000, to_failure=False, **own,
            ),
            GymSessionExercise(
                id=done, session_id=workout, position=0, custom_exercise_id=own_exercise,
                skipped=False, **own,
            ),
        ],
        [
            GymSet(
                id=new_id(), session_exercise_id=done, position=0, kind="working",
                weight_g=22_500, reps=10, rir=2, done=True, to_failure=False, **own,
            ),
        ],
    ):
        session.add_all(rows)
        await session.flush()


@pytest.mark.asyncio
async def test_every_personal_module_is_in_the_file(world: World) -> None:
    await fill_every_module(world, world.ana)

    book = await _download(world, world.ana)

    [lunch] = [row for row in book["Movimientos"] if row["Nombre"] == "Almuerzo"]
    assert (lunch["Tipo"], lunch["Categorías"]) == ("Gasto", "Comida")
    assert lunch["Monto"] == 20_000
    assert lunch["Fecha"].date() == TODAY
    assert {row["Origen"] for row in book["Movimientos"]} == {
        "Registrado por ti", "Retiro de ahorro",
    }
    [internet] = book["Recurrentes"]
    assert (internet["Nombre"], internet["Categorías"], internet["Frecuencia"]) == (
        "Internet", "Comida", "Mensual",
    )
    [limit] = book["Presupuestos"]
    assert (limit["Categoría"], limit["Límite al mes"]) == ("Comida", 5_000)
    [planned] = book["Plan del mes"]
    assert (planned["Grupo"], planned["Nombre"], planned["Subcategoría"]) == (
        "Gastos", "Mercado del mes", "Mercado",
    )
    [visa] = book["Tarjetas"]
    assert (visa["Nombre"], visa["Últimos 4 dígitos"]) == ("Visa", "1234")
    assert [r["Descripción"] for r in book["Compras con tarjeta"]] == ["Nevera"]
    assert [r["Monto"] for r in book["Pagos de tarjeta"]] == [50_000]
    assert [r["Saldo del extracto"] for r in book["Extractos"]] == [77_000]
    [car] = book["Deudas"]
    assert (car["Nombre"], car["Saldo pendiente"]) == ("Carro", 400_000)
    assert [(r["Deuda"], r["Monto"]) for r in book["Abonos a deudas"]] == [("Carro", 100_000)]
    [trip] = book["Ahorros"]
    assert (trip["Nombre"], trip["Meta"], trip["Ahorrado"]) == ("Viaje", 900_000, 60_000)
    assert {(r["Tipo"], r["Monto"]) for r in book["Movimientos de ahorro"]} == {
        ("Abono", 100_000), ("Retiro", 40_000),
    }
    [leg] = book["Rutinas"]
    assert (leg["Rutina"], leg["Día"], leg["Ejercicio"]) == ("Pierna", "Martes", "Remo con mochila")
    assert (leg["Mínimo"], leg["Máximo"], leg["Peso"], leg["Unidad"]) == (8, 12, 20, "kg")
    [trained] = book["Entrenamientos"]
    assert (trained["Ejercicio"], trained["Peso"], trained["Repeticiones"]) == (
        "Remo con mochila", 22.5, 10,
    )
    [invented] = book["Ejercicios propios"]
    assert (invented["Músculo principal"], invented["Otros músculos"]) == ("Dorsales", "Bíceps")
    [kyoto] = book["Viajes"]
    assert (kyoto["País"], kyoto["Ciudad"], kyoto["Estado"]) == ("Japón", "Kioto", "Estuve")
    [lamp] = book["Listas"]
    assert (lamp["Lista"], lamp["Nombre"], lamp["Estado"]) == ("Compras", "Lámpara", "Por comprar")
    [note] = book["Notas"]
    assert (note["Área"], note["Ruta"], note["Título"]) == ("Universidad", "Redes", "Redes")
    assert (note["Texto"], note["Parte"]) == ("Capas", 1)
    assert (note["Favorita"], note["En papelera"]) == ("Sí", "No")
    assert note["Creada el"].date() == note["Editada el"].date() == TODAY


@pytest.mark.asyncio
async def test_an_empty_list_is_still_a_list(world: World) -> None:
    body = {"name": "Libros", "kind": "watch", "icon": "book"}
    await world.ok("POST", "/me/hub/lists", world.ana, body)
    [books] = (await _download(world, world.ana))["Listas"]
    assert (books["Lista"], books["Nombre"]) == ("Libros", None)


@pytest.mark.asyncio
async def test_an_area_without_notes_and_a_note_without_area(world: World) -> None:
    await world.ok("POST", "/me/hub/areas", world.ana, {"name": "Recetas", "icon": "fork-knife"})
    await world.ok("POST", "/me/hub/notes", world.ana, {"content": doc("=1+1")})
    response = await world.call("GET", "/me/export", world.ana)
    empty, loose = _read(response.content)["Notas"]
    assert (empty["Área"], empty["Título"], empty["Texto"]) == ("Recetas", None, None)
    assert (loose["Área"], loose["Título"] or "", loose["Texto"]) == (None, "", "=1+1")
    sheet = load_workbook(BytesIO(response.content))["Notas"]
    [cell] = [c for row in sheet.iter_rows() for c in row if c.value == "=1+1"]
    assert cell.data_type == "s"


@pytest.mark.asyncio
async def test_pages_bring_their_path_their_blocks_and_the_trash(world: World) -> None:
    notes = "/me/hub/notes"
    top = (await world.ok("POST", notes, world.ana, {"title": "Semestre 5"}))["note"]
    child = (await world.ok("POST", notes, world.ana, {
        "title": "Redes", "parent_id": top["id"], "content": doc(
            node("table", row("tableHeader", "Modelo", "Ejemplo"), row("tableCell", "Red", "IP")),
            node("taskList", node("taskItem", p("Leer"), checked=True),
                 node("taskItem", p("Repasar"), checked=False)),
            details("Clase", p("Ver ", mention(top["id"]))),
        ),
    }))["note"]
    gone = (await world.ok("POST", notes, world.ana, {"parent_id": child["id"]}))["note"]
    await world.ok("DELETE", f"{notes}/{gone['id']}", world.ana)

    found = (await _download(world, world.ana))["Notas"]

    assert [(row["Ruta"], row["En papelera"]) for row in found] == [
        ("Semestre 5", "No"), ("Semestre 5 / Redes", "No"),
        ("Semestre 5 / Redes / Sin título", "Sí"),
    ]
    assert found[0]["Texto"] == "Redes"
    assert found[1]["Texto"] == (
        "Modelo\tEjemplo\nRed\tIP\n[x] Leer\n[ ] Repasar\nClase\nVer Semestre 5"
    )


@pytest.mark.asyncio
async def test_a_long_note_is_whole_in_several_rows(world: World) -> None:
    """A cell of Excel takes 32,767 UTF-16 units, and an emoji is two of them."""
    line = "= línea con *marcas*, 😀 y espacios  \n"
    body = (line * 3_000)[:99_999] + "."
    await world.ok("POST", "/me/hub/notes", world.ana, {"title": "Larga", "content": doc(body)})
    rows = (await _download(world, world.ana))["Notas"]
    assert "".join(row["Texto"] for row in rows) == body
    assert [row["Parte"] for row in rows] == list(range(1, len(rows) + 1))
    assert {row["Título"] for row in rows} == {"Larga"}
    assert all(len(row["Texto"].encode("utf-16-le")) // 2 <= 32_767 for row in rows)


@pytest.mark.asyncio
async def test_what_others_keep_to_themselves_is_not_in_it(world: World) -> None:
    """Not even for an administrator, and not what they left visible either."""
    assert (await world.join(world.ana, world.daniel, move=True)).status_code == 201
    await world.ok("PUT", "/me/visibility", world.papa, {
        "income": "public", "expenses": "public", "savings": "public", "debts": "public",
    })
    await world.spend(world.papa, "Comida", 54_321, "Regalo sorpresa")
    await world.ok("POST", "/me/savings-goals", world.papa, {
        "name": "Anillo", "target_amount_minor": 900_000,
    })
    await world.ok("POST", "/me/hub/lists", world.papa, {
        "name": "Ideas de regalo", "kind": "buy", "icon": "gift",
    })
    await world.ok("POST", "/me/hub/areas", world.papa, {"name": "Diario", "icon": "user"})
    letter = {"title": "Carta", "content": doc("Te quiero")}
    await world.ok("POST", "/me/hub/notes", world.papa, letter)
    await _lend(world, world.papa, world.ana, "Entre nosotros")

    found = " | ".join(_texts(await _download(world, world.daniel)))

    for secret in ("Regalo sorpresa", "54321", "Anillo", "Ideas de regalo", "Entre nosotros",
                   "Diario", "Carta", "Te quiero"):
        assert secret not in found
    for email in ("papa@move.example.com", "ana@move.example.com"):
        assert email not in found


@pytest.mark.asyncio
async def test_nothing_that_opens_the_account_is_in_it(world: World) -> None:
    user = await world.session.scalar(select(User).where(User.display_name == "daniel"))
    assert user is not None
    tokens = await world.session.scalars(
        select(RefreshToken.token_hash).where(RefreshToken.user_id == user.id)
    )
    code = await world.invite(world.daniel)
    found = " | ".join(_texts(await _download(world, world.daniel)))
    for secret in (user.password_hash, "argon2", code, *tokens):
        assert secret not in found


@pytest.mark.asyncio
async def test_what_the_household_shares_says_who(world: World) -> None:
    await world.pay_into_the_pot(world.daniel, world.papa)
    await world.ok("POST", "/household-expenses", world.papa, {
        "category_id": await world.category(world.papa, "Comida"), "amount_minor": 80_000,
        "name": "Mercado", "occurred_on": TODAY.isoformat(), "funding": "member",
        "counts_as_contribution": True,
    })
    await world.ok("POST", "/household-expenses", world.daniel, {
        "category_id": await world.category(world.daniel, "Comida"), "amount_minor": 10_000,
        "name": "Pan", "occurred_on": TODAY.isoformat(), "funding": "pot",
    })

    book = await _download(world, world.daniel)

    paid = {(r["Miembro"], r["Monto"], r["En especie"]) for r in book["Aportes"]}
    assert paid == {("papa", 300_000, "No"), ("papa", 80_000, "Sí")}
    assert {(r["Nombre"], r["Pagado con"]) for r in book["Gastos del hogar"]} == {
        ("Mercado", "papa"), ("Pan", "El fondo del hogar"),
    }
    # The movement it left in Papá's own ledger is his.
    assert "Movimientos" not in book


@pytest.mark.asyncio
async def test_a_loan_is_in_the_file_of_both_parties(world: World) -> None:
    loan = await _lend(world, world.daniel, world.papa, "Para el arriendo")
    await world.ok("POST", f"/loans/{loan['id']}/payments", world.papa, {
        "amount_minor": 20_000, "paid_on": TODAY.isoformat(),
    })
    for who in (world.daniel, world.papa):
        book = await _download(world, who)
        [lent] = book["Préstamos familiares"]
        assert (lent["Quién presta"], lent["Quién recibe"]) == ("daniel", "papa")
        assert (lent["Monto"], lent["Saldo pendiente"]) == (70_000, 50_000)
        assert lent["Nota"] == "Para el arriendo"
        assert [r["Monto"] for r in book["Abonos a préstamos"]] == [20_000]


@pytest.mark.asyncio
async def test_only_your_own_chores(world: World) -> None:
    await world.ok("POST", "/chore-cycles", world.daniel, {
        "starts_on": TODAY.isoformat(), "ends_on": TODAY.isoformat(),
    })
    mine = UUID(await world.member_id(world.daniel))
    assigned = len((await world.session.scalars(
        select(ChoreAssignment.id).where(ChoreAssignment.member_id == mine)
    )).all())
    rows = (await _download(world, world.daniel)).get("Tareas", [])
    assert assigned and len(rows) == assigned


@pytest.mark.asyncio
async def test_someone_removed_keeps_their_own_but_not_the_household(world: World) -> None:
    await world.pay_into_the_pot(world.daniel, world.papa)
    await world.spend(world.papa, "Comida", 20_000, "Almuerzo")
    await world.ok("POST", "/household-expenses", world.daniel, {
        "category_id": await world.category(world.daniel, "Comida"), "amount_minor": 10_000,
        "name": "Pan", "occurred_on": TODAY.isoformat(), "funding": "pot",
    })
    await world.remove(world.daniel, await world.member_id(world.papa))

    book = await _download(world, world.papa)

    assert "Almuerzo" in {row["Nombre"] for row in book["Movimientos"]}
    assert [r["Monto"] for r in book["Aportes"]] == [300_000]
    assert "Gastos del hogar" not in book


@pytest.mark.asyncio
async def test_after_moving_nothing_is_counted_twice(world: World) -> None:
    await world.pay_into_the_pot(world.daniel, world.papa)
    await world.spend(world.papa, "Comida", 20_000, "Almuerzo")
    await world.move(world.papa, world.ana)

    book = await _download(world, world.papa)

    assert sorted(r["Monto"] for r in book["Movimientos"]) == [20_000, 300_000]
    [paid] = book["Aportes"]
    assert (paid["Hogar"], paid["Monto"]) == ("Familia", 300_000)
    assert _profile(book)["Hogar"] == "Casa de Ana"


@pytest.mark.asyncio
async def test_a_name_that_looks_like_a_formula_stays_text(world: World) -> None:
    name = '=HYPERLINK("https://example.com";"ver")'
    await world.spend(world.ana, "Comida", 20_000, name)
    response = await world.call("GET", "/me/export", world.ana)
    sheet = load_workbook(BytesIO(response.content))["Movimientos"]
    [cell] = [c for row in sheet.iter_rows() for c in row if c.value == name]
    assert cell.data_type == "s"


@pytest.mark.asyncio
async def test_cents_are_cents(world: World) -> None:
    await world.spend(world.ana, "Comida", 12_345, "Almuerzo")
    await world.session.execute(
        update(Household).where(Household.name == "Casa de Ana").values(currency="USD")
    )
    response = await world.call("GET", "/me/export", world.ana)
    [lunch] = _read(response.content)["Movimientos"]
    assert Decimal(str(lunch["Monto"])) == Decimal("123.45")


@pytest.mark.asyncio
async def test_it_cannot_be_asked_for_without_end(world: World) -> None:
    for _ in range(data_export.MAX_PER_HOUR):
        assert (await world.call("GET", "/me/export", world.ana)).status_code == 200
    assert (await world.call("GET", "/me/export", world.ana)).status_code == 429
    assert (await world.call("GET", "/me/export", world.papa)).status_code == 200


def test_every_table_is_in_the_file_or_says_why_not() -> None:
    """A new table must be sorted, or its owner would get an incomplete copy."""
    tables = set(Base.metadata.tables)
    assert data_export.EXPORTED | set(data_export.LEFT_OUT) == tables
    assert not data_export.EXPORTED & set(data_export.LEFT_OUT)
    assert all(data_export.LEFT_OUT.values())


def test_every_country_has_a_name() -> None:
    from family_api.services.travel import country_codes

    assert set(data_export.country_names()) == country_codes()
