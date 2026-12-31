import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.main import app

from .test_budgets import _category_id, _open_hub

LARGEST = 2**53 - 1


def _amounts(schema: dict) -> dict[str, dict]:
    """Every whole-number `*_minor` property, with its limits."""
    found = {}
    for name, field in schema.get("properties", {}).items():
        options = field.get("anyOf", [field])
        for option in options:
            if name.endswith("_minor") and option.get("type") == "integer":
                found[name] = option
    return found


def test_every_amount_the_api_takes_has_the_same_cap() -> None:
    document = app.openapi()
    schemas = document["components"]["schemas"]
    # A body's nested models, such as the pledges of a period, count too.
    pending = [
        operation["requestBody"]["content"]["application/json"]["schema"]
        for path in document["paths"].values()
        for operation in path.values()
        if "requestBody" in operation
    ]
    bodies: set[str] = set()
    while pending:
        node = pending.pop()
        if isinstance(node, list):
            pending.extend(node)
        elif isinstance(node, dict):
            pending.extend(node.values())
            name = str(node.get("$ref", "")).removeprefix("#/components/schemas/")
            if name and name not in bodies:
                bodies.add(name)
                pending.append(schemas[name])

    caps = {
        f"{body}.{name}": limits.get("maximum")
        for body in sorted(bodies)
        for name, limits in _amounts(schemas[body]).items()
    }
    assert len(caps) > 20
    assert {field for field, cap in caps.items() if cap != LARGEST} == set()


@pytest.mark.asyncio
@pytest.mark.parametrize(("amount", "accepted"), [(2**63, False), (2**53, False), (LARGEST, True)])
async def test_an_amount_past_the_cap_is_refused(
    client: AsyncClient, db_session: AsyncSession, amount: int, accepted: bool
) -> None:
    headers = await _open_hub(client, db_session)
    comida = await _category_id(client, headers, "expense", "Comida")

    budget = await client.put(
        f"/api/v1/me/hub/budgets/{comida}", json={"amount_minor": amount}, headers=headers
    )
    transaction = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [comida],
            "amount_minor": amount, "occurred_on": "2026-09-05",
        },
        headers=headers,
    )
    goal = await client.post(
        "/api/v1/me/savings-goals",
        json={"name": "Moto", "target_amount_minor": amount},
        headers=headers,
    )
    expected = (200, 201, 201) if accepted else (422, 422, 422)
    assert (budget.status_code, transaction.status_code, goal.status_code) == expected
