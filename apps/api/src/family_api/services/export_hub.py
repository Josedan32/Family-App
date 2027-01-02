"""A person's gym, travels, lists and notes, sheet by sheet. Nobody else ever sees them."""

import json
from collections.abc import Sequence
from decimal import Decimal
from functools import lru_cache
from importlib import resources
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from family_api import note_document
from family_api.db.models.gym import (
    GymCustomExercise,
    GymRoutine,
    GymRoutineExercise,
    GymSession,
    GymSessionExercise,
)
from family_api.db.models.household import HouseholdMember
from family_api.db.models.lists import ListItem, MemberList
from family_api.db.models.notes import Note
from family_api.services import areas as areas_service
from family_api.services import export_labels as labels
from family_api.services import gym as gym_service
from family_api.services import travel as travel_service
from family_api.services.gym_plan import planned_sets
from family_api.services.workbook import Money, Sheet, Value, in_cells

_GRAMS = {"kg": Decimal(1000), "lb": Decimal("453.59237")}


@lru_cache(maxsize=1)
def country_names() -> dict[str, str]:
    """`apps/web/scripts/build-travel-map.mjs` writes it, with the map's own names."""
    file = resources.files("family_api").joinpath("data/country_names.json")
    names: dict[str, str] = json.loads(file.read_text("utf-8"))
    return names


def _weight(grams: int | None, unit: str) -> Decimal | None:
    return None if grams is None else (grams / _GRAMS[unit]).quantize(Decimal("0.01"))


async def _routines(session: AsyncSession, member: HouseholdMember, unit: str) -> Sheet:
    routines = await session.scalars(
        select(GymRoutine)
        .where(GymRoutine.member_id == member.id)
        .options(
            selectinload(GymRoutine.exercises).selectinload(GymRoutineExercise.custom_exercise),
            selectinload(GymRoutine.exercises).selectinload(GymRoutineExercise.planned_sets),
        )
        .order_by(GymRoutine.weekday.nulls_last(), GymRoutine.created_at, GymRoutine.id)
    )
    rows: list[Sequence[Value]] = []
    for routine in routines:
        day = None if routine.weekday is None else labels.WEEKDAY[routine.weekday]
        about = (routine.name, day, routine.archived_at is not None, routine.notes)
        if not routine.exercises:
            rows.append((*about, *(None,) * 12))
        for line in routine.exercises:
            shown = gym_service.label(line)
            for number, one in enumerate(planned_sets(line), start=1):
                rows.append((
                    *about, shown.name, number, labels.SET_KIND[one.kind],
                    labels.MEASURE[shown.measure], one.target_min, one.target_max,
                    _weight(one.weight_g, unit), None if one.weight_g is None else unit,
                    one.to_failure, line.rir_min, line.rest_seconds, line.note,
                ))
    return Sheet(
        "Rutinas",
        (
            "Rutina", "Día", "Archivada", "Notas de la rutina", "Ejercicio", "Serie",
            "Tipo de serie", "Se mide en", "Mínimo", "Máximo", "Peso", "Unidad", "Al fallo",
            "RIR", "Descanso (segundos)", "Nota",
        ),
        rows,
    )


async def _workouts(session: AsyncSession, member: HouseholdMember, unit: str) -> Sheet:
    workouts = await session.scalars(
        select(GymSession)
        .where(GymSession.member_id == member.id)
        .options(
            selectinload(GymSession.exercises).selectinload(GymSessionExercise.custom_exercise),
            selectinload(GymSession.exercises).selectinload(GymSessionExercise.sets),
        )
        .order_by(GymSession.started_at.desc(), GymSession.id.desc())
    )
    rows: list[Sequence[Value]] = []
    for workout in workouts:
        minutes = (
            None if workout.finished_at is None
            else int((workout.finished_at - workout.started_at).total_seconds() // 60)
        )
        about = (workout.performed_on, workout.name, minutes, workout.notes)
        if not any(line.sets for line in workout.exercises):
            rows.append((*about, *(None,) * 11))
        for line in workout.exercises:
            name = gym_service.label(line).name
            rows.extend(
                (
                    *about, name, number, labels.SET_KIND[one.kind],
                    _weight(one.weight_g, unit), None if one.weight_g is None else unit,
                    one.reps, one.seconds, one.rir, one.to_failure, one.done, line.note,
                )
                for number, one in enumerate(line.sets, start=1)
            )
    return Sheet(
        "Entrenamientos",
        (
            "Fecha", "Entrenamiento", "Minutos", "Notas del entrenamiento", "Ejercicio", "Serie",
            "Tipo de serie", "Peso", "Unidad", "Repeticiones", "Segundos", "RIR", "Al fallo",
            "Hecha", "Nota",
        ),
        rows,
    )


async def _own_exercises(session: AsyncSession, member: HouseholdMember) -> Sheet:
    exercises = await session.scalars(
        select(GymCustomExercise)
        .where(GymCustomExercise.member_id == member.id)
        .order_by(GymCustomExercise.name)
    )
    return Sheet(
        "Ejercicios propios",
        (
            "Nombre", "Músculo principal", "Otros músculos", "Equipo", "Se mide en", "Archivado",
        ),
        [
            (
                one.name, labels.MUSCLE[one.primary_muscle],
                ", ".join(labels.MUSCLE[muscle] for muscle in one.secondary_muscles) or None,
                labels.EQUIPMENT[one.equipment], labels.MEASURE[one.measure],
                one.archived_at is not None,
            )
            for one in exercises
        ],
    )


async def _travels(session: AsyncSession, member: HouseholdMember) -> Sheet:
    names = country_names()
    return Sheet(
        "Viajes", ("País", "Ciudad", "Estado", "Año", "Latitud", "Longitud"),
        [
            (
                names.get(place.country_code, place.country_code), place.city,
                labels.PLACE_STATUS[place.status], place.year, place.latitude, place.longitude,
            )
            for place in await travel_service.list_places(session, member)
        ],
    )


async def _lists(
    session: AsyncSession, member: HouseholdMember, currency: str, timezone: str
) -> Sheet:
    rows = await session.execute(
        select(MemberList, ListItem)
        .outerjoin(ListItem, ListItem.list_id == MemberList.id)
        .where(MemberList.member_id == member.id)
        .order_by(MemberList.position, MemberList.id, ListItem.created_at, ListItem.id)
    )
    return Sheet(
        "Listas",
        (
            "Lista", "Tipo", "Nombre", "Estado", "Grupo", "Precio aproximado", "Prioridad",
            "Terminado el", "Enlace", "Nota",
        ),
        [
            (one.name, labels.LIST_KIND[one.kind], *(None,) * 8)
            if item is None
            else (
                one.name, labels.LIST_KIND[one.kind], item.name,
                labels.ITEM_STATUS[one.kind].get(item.status, item.status), item.group_name,
                None if item.price_minor is None else Money(item.price_minor, currency),
                None if item.priority is None else labels.ITEM_PRIORITY[item.priority],
                None if item.done_at is None
                else item.done_at.astimezone(ZoneInfo(timezone)).date(),
                item.url, item.note,
            )
            for one, item in rows
        ],
    )


async def _notes(session: AsyncSession, member: HouseholdMember, timezone: str) -> Sheet:
    """Each page after the one it is in, and then the trash. A long text takes more rows.

    An area without pages is there too.
    """
    zone = ZoneInfo(timezone)
    pages = {note.id: note for note in await session.scalars(
        select(Note).where(Note.member_id == member.id).order_by(Note.position, Note.id)
    )}
    titles = {note.id: note.title.strip() or "Sin título" for note in pages.values()}
    inside: dict[UUID | None, list[Note]] = {}
    for note in pages.values():
        inside.setdefault(note.parent_id, []).append(note)
    rows: list[Sequence[Value]] = []
    trash: list[Sequence[Value]] = []

    def add(area: str | None, note: Note, above: str) -> None:
        path = f"{above}{titles[note.id]}"
        (trash if note.deleted_at else rows).extend(
            (
                area, path, note.title, text, part, note.pinned, note.deleted_at is not None,
                note.created_at.astimezone(zone).date(), note.edited_at.astimezone(zone).date(),
            )
            for part, text in enumerate(
                in_cells(note_document.text_of(note.content, titles)), start=1
            )
        )
        for child in inside.get(note.id, []):
            add(area, child, f"{path} / ")

    for area in [*await areas_service.list_areas(session, member), None]:
        found = [note for note in inside.get(None, []) if note.area_id == (area and area.id)]
        if area and not found:
            rows.append((area.name, *(None,) * 8))
        for note in found:
            add(area.name if area else None, note, "")
    return Sheet(
        "Notas",
        (
            "Área", "Ruta", "Título", "Texto", "Parte", "Favorita", "En papelera", "Creada el",
            "Editada el",
        ),
        [*rows, *trash],
    )


async def hub_sheets(
    session: AsyncSession, member: HouseholdMember, currency: str, timezone: str
) -> list[Sheet]:
    unit = await gym_service.weight_unit(session, member)
    return [
        await _routines(session, member, unit),
        await _workouts(session, member, unit),
        await _own_exercises(session, member),
        await _travels(session, member),
        await _lists(session, member, currency, timezone),
        await _notes(session, member, timezone),
    ]
