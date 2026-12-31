from datetime import date

import pytest
import pytest_asyncio
from httpx import AsyncClient


async def _member(client: AsyncClient) -> dict[str, str]:
    registered = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "daniel@example.com",
            "password": "correct-horse-battery",
            "display_name": "Daniel",
        },
    )
    token = registered.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    await client.post("/api/v1/households", json={"name": "Hogar"}, headers=headers)
    return headers


@pytest.mark.asyncio
async def test_seeded_expense_categories_are_listed(client: AsyncClient) -> None:
    headers = await _member(client)
    response = await client.get("/api/v1/categories?kind=expense", headers=headers)

    assert response.status_code == 200
    names = {c["name"] for c in response.json()}
    assert {"Transporte", "Comida", "Salud", "Aporte al hogar"} <= names


@pytest.mark.asyncio
async def test_only_the_contribution_category_is_marked_unpickable(
    client: AsyncClient,
) -> None:
    """A picker must hide only 'Aporte al hogar' — every other seeded default
    (Comida, Transporte, ...) is a normal, pickable category, even though all
    of them share `is_system=True` (archive-only-never-delete protection)."""
    headers = await _member(client)
    response = await client.get("/api/v1/categories?kind=expense", headers=headers)

    by_name = {c["name"]: c for c in response.json()}
    assert by_name["Aporte al hogar"]["is_contribution_category"] is True
    assert by_name["Comida"]["is_system"] is True
    assert by_name["Comida"]["is_contribution_category"] is False


@pytest.mark.asyncio
async def test_member_can_create_a_category(client: AsyncClient) -> None:
    headers = await _member(client)
    response = await client.post(
        "/api/v1/categories", json={"kind": "expense", "name": "Mascotas"}, headers=headers
    )

    assert response.status_code == 201
    assert response.json()["name"] == "Mascotas"
    assert response.json()["is_system"] is False


@pytest.mark.asyncio
async def test_duplicate_category_name_in_the_same_kind_is_rejected(
    client: AsyncClient,
) -> None:
    headers = await _member(client)
    await client.post(
        "/api/v1/categories", json={"kind": "expense", "name": "Mascotas"}, headers=headers
    )
    response = await client.post(
        "/api/v1/categories", json={"kind": "expense", "name": "Mascotas"}, headers=headers
    )

    assert response.status_code == 409


@pytest.mark.asyncio
async def test_deleting_a_category_archives_it(client: AsyncClient) -> None:
    headers = await _member(client)
    created = await client.post(
        "/api/v1/categories", json={"kind": "expense", "name": "Mascotas"}, headers=headers
    )
    category_id = created.json()["id"]

    deleted = await client.delete(f"/api/v1/categories/{category_id}", headers=headers)
    assert deleted.status_code == 204

    listed = await client.get("/api/v1/categories?kind=expense", headers=headers)
    assert "Mascotas" not in {c["name"] for c in listed.json()}

    with_archived = await client.get(
        "/api/v1/categories?kind=expense&include_archived=true", headers=headers
    )
    assert "Mascotas" in {c["name"] for c in with_archived.json()}


class House:
    """An administrator, one member per role, and a neighbour's household."""

    def __init__(self, client: AsyncClient, headers: dict[str, dict[str, str]]) -> None:
        self.client, self.headers = client, headers

    async def send(self, method: str, path: str, body: dict | None = None, by: str = "admin"):
        return await self.client.request(
            method, f"/api/v1/categories{path}", json=body, headers=self.headers[by]
        )

    async def create(self, name: str, by: str = "admin", kind: str = "expense") -> str:
        response = await self.send("POST", "", {"kind": kind, "name": name}, by)
        assert response.status_code == 201
        return response.json()["id"]

    async def named(self, name: str, kind: str = "expense") -> dict:
        listed = await self.send("GET", f"?kind={kind}&include_archived=true")
        return next(c for c in listed.json() if c["name"] == name)


@pytest_asyncio.fixture
async def house(client: AsyncClient) -> House:
    headers = {"admin": await _member(client)}
    for role in ("adult", "teen", "guest", "neighbour"):
        invite = await client.post(
            "/api/v1/households/current/invites",
            json={"role_granted": "adult" if role == "neighbour" else role},
            headers=headers["admin"],
        )
        registered = await client.post(
            "/api/v1/auth/register",
            json={
                "email": f"{role}@example.com", "password": "correct-horse-battery",
                "display_name": role,
            },
        )
        headers[role] = {"Authorization": f"Bearer {registered.json()['access_token']}"}
        if role == "neighbour":
            joined = await client.post(
                "/api/v1/households", json={"name": "Vecinos"}, headers=headers[role]
            )
        else:
            joined = await client.post(
                "/api/v1/households/join", json={"code": invite.json()["code"]},
                headers=headers[role],
            )
        assert joined.status_code == 201
    return House(client, headers)


@pytest.mark.asyncio
@pytest.mark.parametrize("role", ["admin", "adult", "teen"])
async def test_everyone_but_a_guest_creates_categories(house: House, role: str) -> None:
    assert await house.create("Mascotas", by=role)


@pytest.mark.asyncio
async def test_a_guest_creates_none(house: House) -> None:
    response = await house.send("POST", "", {"kind": "expense", "name": "Mascotas"}, "guest")

    assert (response.status_code, response.json()["type"]) == (403, "forbidden_role")


@pytest.mark.asyncio
@pytest.mark.parametrize("role", ["adult", "teen", "guest"])
async def test_only_an_administrator_renames_and_archives(house: House, role: str) -> None:
    category = await house.create("Mascotas")

    renamed = await house.send("PATCH", f"/{category}", {"name": "Perro"}, role)
    archived = await house.send("DELETE", f"/{category}", by=role)

    assert (renamed.status_code, renamed.json()["type"]) == (403, "forbidden_role")
    assert (archived.status_code, archived.json()["type"]) == (403, "forbidden_role")
    assert (await house.named("Mascotas"))["archived_at"] is None


@pytest.mark.asyncio
async def test_an_administrator_renames_one_of_the_household(house: House) -> None:
    category = await house.create("Mascotas", by="teen")

    response = await house.send("PATCH", f"/{category}", {"name": "  Perro "})

    assert response.status_code == 200
    assert response.json()["name"] == "Perro"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("kind", "name"),
    [
        ("expense", "Comida"), ("income", "Salario"), ("expense", "Aporte al hogar"),
        ("income", "Retiro de ahorro"), ("expense", "Préstamo familiar"),
    ],
)
async def test_the_ones_of_the_app_keep_their_name(
    house: House, kind: str, name: str
) -> None:
    category = await house.named(name, kind)

    for method, body in (
        ("PATCH", {"name": "Otra"}),
        ("PATCH", {"name": "Otra", "icon": "coffee"}),
        ("DELETE", None),
    ):
        response = await house.send(method, f"/{category['id']}", body)
        assert (response.status_code, response.json()["type"]) == (409, "system_category")

    assert await house.named(name, kind) == category


@pytest.mark.asyncio
async def test_an_administrator_changes_only_the_icon_of_one_of_the_app(house: House) -> None:
    category = await house.named("Comida")

    refused = await house.send("PATCH", f"/{category['id']}", {"icon": "coffee"}, "adult")
    changed = await house.send("PATCH", f"/{category['id']}", {"icon": "coffee"})

    assert (refused.status_code, refused.json()["type"]) == (403, "forbidden_role")
    assert changed.status_code == 200
    assert await house.named("Comida") == {**category, "icon": "coffee"}


@pytest.mark.asyncio
@pytest.mark.parametrize("name", ["Mascotas", "mascotas", " MASCOTAS ", "comida"])
async def test_a_repeated_name_is_a_409(house: House, name: str) -> None:
    await house.create("Mascotas")
    other = await house.create("Jardín")

    created = await house.send("POST", "", {"kind": "expense", "name": name})
    renamed = await house.send("PATCH", f"/{other}", {"name": name})

    assert (created.status_code, created.json()["type"]) == (409, "duplicate_category")
    assert (renamed.status_code, renamed.json()["type"]) == (409, "duplicate_category")
    assert (await house.named("Jardín"))["id"] == other


@pytest.mark.asyncio
async def test_a_name_kept_by_an_archived_one_says_so(house: House) -> None:
    """Otherwise the list shows no such category and the message makes no sense."""
    category = await house.create("Mascotas")
    await house.send("DELETE", f"/{category}")

    response = await house.send("POST", "", {"kind": "expense", "name": "Mascotas"})

    assert (response.status_code, response.json()["type"]) == (409, "duplicate_category")
    assert "archivada" in response.json()["title"]


@pytest.mark.asyncio
async def test_the_same_name_fits_in_the_other_kind(house: House) -> None:
    await house.create("Mascotas")
    await house.create("Mascotas", kind="income")


@pytest.mark.asyncio
async def test_a_category_can_change_only_its_capitals(house: House) -> None:
    category = await house.create("mascotas")

    response = await house.send("PATCH", f"/{category}", {"name": "Mascotas"})

    assert response.status_code == 200


@pytest.mark.asyncio
@pytest.mark.parametrize("name", ["", "   ", "x" * 61, "a\x00"])
async def test_a_name_that_cannot_be_is_a_422(house: House, name: str) -> None:
    category = await house.create("Mascotas")

    created = await house.send("POST", "", {"kind": "expense", "name": name})
    renamed = await house.send("PATCH", f"/{category}", {"name": name})

    assert (created.status_code, renamed.status_code) == (422, 422)


@pytest.mark.asyncio
async def test_a_category_of_another_household_does_not_exist(house: House) -> None:
    category = await house.create("Mascotas")

    listed = await house.send("GET", "", by="neighbour")
    renamed = await house.send("PATCH", f"/{category}", {"name": "Perro"}, "neighbour")
    archived = await house.send("DELETE", f"/{category}", by="neighbour")

    assert category not in {c["id"] for c in listed.json()}
    assert (renamed.status_code, archived.status_code) == (404, 404)


@pytest.mark.asyncio
async def test_what_used_an_archived_category_still_shows_it(house: House) -> None:
    category = await house.create("Mascotas")
    unused = await house.create("Jardín")
    today = date.today()
    headers = house.headers["admin"]
    spent = await house.client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [category], "amount_minor": 40_000,
            "occurred_on": today.isoformat(),
        },
        headers=headers,
    )
    assert spent.status_code == 201
    await house.client.put(
        f"/api/v1/me/hub/budgets/{category}", json={"amount_minor": 100_000}, headers=headers
    )

    await house.send("DELETE", f"/{category}")
    await house.send("DELETE", f"/{unused}")

    offered = {c["name"] for c in (await house.send("GET", "?kind=expense")).json()}
    movements = await house.client.get("/api/v1/me/transactions", headers=headers)
    overview = (
        await house.client.get(
            f"/api/v1/me/hub/finance-overview?period={today:%Y-%m}", headers=headers
        )
    ).json()
    assert not {"Mascotas", "Jardín"} & offered
    assert movements.json()["items"][0]["categories"][0]["name"] == "Mascotas"
    budgets = {b["name"]: b for b in overview["budgets"]}
    assert "Jardín" not in budgets
    assert (budgets["Mascotas"]["limit_minor"], budgets["Mascotas"]["spent_minor"]) == (
        100_000, 40_000,
    )
    assert "Mascotas" in {c["name"] for c in overview["categories"]}
