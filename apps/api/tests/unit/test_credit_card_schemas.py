from datetime import date
from typing import Any

import pytest
from pydantic import ValidationError

from family_api.schemas.credit_card import BankFiguresRequest, CreateCreditCardPurchaseRequest

FIXED = {"installment_amount_minor": 166_667, "first_installment_on": date(2026, 1, 1)}


def _purchase(**extra: Any) -> CreateCreditCardPurchaseRequest:
    return CreateCreditCardPurchaseRequest(
        **{
            "description": "TV", "amount_minor": 1_000_000, "purchased_on": date(2026, 1, 1),
            **extra,
        }
    )


@pytest.mark.parametrize(
    "plan", [{}, {"installments_total": 6}, {"installments_total": 6, **FIXED}]
)
def test_a_plan_is_the_installments_alone_or_the_three_fields(plan: dict[str, Any]) -> None:
    assert _purchase(**plan).installments_total == plan.get("installments_total")


@pytest.mark.parametrize(
    "plan",
    [
        {"installments_total": 6, "installment_amount_minor": 166_667},
        {"installments_total": 6, "first_installment_on": date(2026, 1, 1)},
        FIXED,
        {"installments_total": 6, "kind": "advance", **FIXED},
        {"installments_total": 2, "kind": "charge"},
        {"installments_total": 6, "amount_minor": 5},
        {"kind": "refund"},
    ],
    ids=["no-date", "no-amount", "no-total", "fixed-advance", "charge", "too-many", "kind"],
)
def test_a_plan_that_makes_no_sense_is_rejected(plan: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        _purchase(**plan)


def test_the_banks_total_covers_its_minimum() -> None:
    with pytest.raises(ValidationError):
        BankFiguresRequest(
            minimum_payment_minor=2, total_payment_minor=1, payment_due_on=date(2026, 1, 30)
        )
