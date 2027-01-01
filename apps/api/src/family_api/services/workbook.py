"""Rows as a spreadsheet: a file that opens the same on a phone and a computer."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from io import BytesIO
from typing import Any

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE, Cell, WriteOnlyCell
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter
from openpyxl.worksheet._write_only import WriteOnlyWorksheet

from family_api.money import minor_units

_WIDEST = 48
# What a cell of Excel holds, in UTF-16 units. `openpyxl` cuts the rest without a word.
_CELL = 32_767


@dataclass(frozen=True)
class Money:
    amount_minor: int
    currency: str


# A float is a rate, as the cards keep it. Money is never one.
Value = str | int | float | Decimal | bool | date | Money | None


@dataclass(frozen=True)
class Sheet:
    name: str
    columns: tuple[str, ...]
    rows: Sequence[Sequence[Value]]


def in_cells(text: str) -> list[str]:
    """In as many pieces as cells it takes. An emoji counts twice and is never split."""
    pieces, start, size = [], 0, 0
    for at, letter in enumerate(text):
        units = 2 if ord(letter) > 0xFFFF else 1
        if size + units > _CELL:
            pieces.append(text[start:at])
            start, size = at, 0
        size += units
    return [*pieces, text[start:]]


def _plain(sheet: WriteOnlyWorksheet, value: Any) -> Cell:
    """Its type stubs know neither `Decimal` nor `date`, which it writes well."""
    cell: Cell = WriteOnlyCell(sheet, value)
    return cell


def _cell(sheet: WriteOnlyWorksheet, value: Value) -> Cell:
    if isinstance(value, bool):
        value = "Sí" if value else "No"
    if isinstance(value, str):
        cell = _plain(sheet, ILLEGAL_CHARACTERS_RE.sub("", value))
        # What someone typed is never a formula, whatever it starts with.
        cell.data_type = "s"
        return cell
    if isinstance(value, Money):
        decimals = minor_units(value.currency)
        cell = _plain(sheet, Decimal(value.amount_minor).scaleb(-decimals))
        cell.number_format = "#,##0.00" if decimals else "#,##0"
        return cell
    cell = _plain(sheet, value)
    if isinstance(value, date):
        cell.number_format = "yyyy-mm-dd"
    return cell


def _width(sheet: Sheet, column: int) -> int:
    longest = max(
        (len(row[column]) for row in sheet.rows if isinstance(row[column], str)),  # type: ignore[arg-type]
        default=0,
    )
    return min(max(longest, len(sheet.columns[column]), 10) + 2, _WIDEST)


def render(sheets: Sequence[Sheet]) -> bytes:
    book = Workbook(write_only=True)
    for sheet in sheets:
        page = book.create_sheet(sheet.name)
        page.freeze_panes = "A2"
        for column in range(len(sheet.columns)):
            page.column_dimensions[get_column_letter(column + 1)].width = _width(sheet, column)
        head = [_cell(page, title) for title in sheet.columns]
        for cell in head:
            cell.font = Font(bold=True)
        page.append(head)
        for row in sheet.rows:
            page.append([_cell(page, value) for value in row])
    file = BytesIO()
    book.save(file)
    return file.getvalue()
