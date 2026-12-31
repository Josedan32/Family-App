import base64

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.user import User

# One pixel each, as an image program writes them.
JPEG = base64.b64decode(
    "/9j/2wBDABsSFBcUERsXFhceHBsgKEIrKCUlKFE6PTBCYFVlZF9VXVtqeJmBanGQc1tdhbWGkJ6jq62rZ4C8ybqm"
    "x5moq6T/2wBDARweHigjKE4rK06kbl1upKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSk"
    "pKSkpKSkpKT/wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAA"
    "AAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AAA//"
    "2Q=="
)
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAMAAAAoyzS7AAAAA1BMVEWAgICQdD0xAAAACXBIWXMAAAPoAAAD6AG1"
    "e1JrAAAACklEQVQImWNgAAAAAgAB9HFkpgAAAABJRU5ErkJggg=="
)
WEBP = base64.b64decode(
    "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEABABoJaQAA3AA5EAA"
)
PDF = b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\n"
SVG = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'


def _data_url(kind: str, content: bytes) -> str:
    return f"data:{kind};base64,{base64.b64encode(content).decode()}"


async def _register(client: AsyncClient) -> str:
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "daniel@example.com",
            "password": "correct-horse-battery",
            "display_name": "Daniel",
        },
    )
    return response.json()["access_token"]


@pytest.mark.asyncio
async def test_member_can_edit_their_own_profile(client: AsyncClient) -> None:
    token = await _register(client)
    headers = {"Authorization": f"Bearer {token}"}

    response = await client.patch(
        "/api/v1/me/profile",
        json={"display_name": "Daniel H.", "birth_date": "2003-05-14"},
        headers=headers,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["display_name"] == "Daniel H."
    assert body["birth_date"] == "2003-05-14"


@pytest.mark.asyncio
async def test_age_is_derived_from_birth_date(client: AsyncClient) -> None:
    """FR-M1-06: the response carries an age, the database does not."""
    token = await _register(client)
    headers = {"Authorization": f"Bearer {token}"}
    await client.patch(
        "/api/v1/me/profile", json={"birth_date": "2000-01-01"}, headers=headers
    )

    response = await client.get("/api/v1/auth/me", headers=headers)

    assert response.json()["age"] >= 25


@pytest.mark.asyncio
async def test_profile_edit_requires_authentication(client: AsyncClient) -> None:
    response = await client.patch("/api/v1/me/profile", json={"display_name": "X"})
    assert response.status_code == 401


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("kind", "content"), [("image/jpeg", JPEG), ("image/png", PNG), ("image/webp", WEBP)]
)
async def test_photo_url_within_cap_is_saved(
    client: AsyncClient, kind: str, content: bytes
) -> None:
    token = await _register(client)
    headers = {"Authorization": f"Bearer {token}"}
    photo_url = _data_url(kind, content)

    response = await client.patch(
        "/api/v1/me/profile", json={"photo_url": photo_url}, headers=headers
    )

    assert response.status_code == 200
    assert response.json()["photo_url"] == photo_url


@pytest.mark.asyncio
async def test_oversized_photo_url_is_rejected(client: AsyncClient) -> None:
    """A stray huge payload must not bloat the users table (task-2 brief)."""
    token = await _register(client)
    headers = {"Authorization": f"Bearer {token}"}
    photo_url = "data:image/jpeg;base64," + ("a" * 260_000)

    response = await client.patch(
        "/api/v1/me/profile", json={"photo_url": photo_url}, headers=headers
    )

    assert response.status_code == 400
    body = response.json()
    assert body["type"] == "photo_too_large"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "photo_url",
    [
        pytest.param("https://example.com/me.jpg", id="address"),
        pytest.param("me", id="text"),
        pytest.param("", id="empty"),
        pytest.param(_data_url("image/svg+xml", SVG), id="svg"),
        pytest.param(_data_url("image/png", SVG), id="svg called png"),
        pytest.param(_data_url("image/jpeg", PDF), id="pdf called jpeg"),
        pytest.param(_data_url("image/jpeg", PNG), id="png called jpeg"),
        pytest.param(_data_url("image/webp", b"RIFF\x04\x00\x00\x00WAVE"), id="wav called webp"),
        pytest.param(_data_url("image/jpeg", b""), id="no content"),
        pytest.param(_data_url("image/jpeg", JPEG)[:-1] + "*", id="not base64"),
        pytest.param(_data_url("image/jpeg", JPEG) + "\n", id="line break"),
        pytest.param("data:image/jpeg;base64,ñ", id="not ascii"),
        pytest.param("data:image/jpeg," + "a" * 40, id="not encoded"),
        pytest.param(" " + _data_url("image/jpeg", JPEG), id="space before"),
    ],
)
async def test_anything_but_an_image_is_rejected(client: AsyncClient, photo_url: str) -> None:
    token = await _register(client)
    headers = {"Authorization": f"Bearer {token}"}
    kept = _data_url("image/png", PNG)
    await client.patch("/api/v1/me/profile", json={"photo_url": kept}, headers=headers)

    response = await client.patch(
        "/api/v1/me/profile",
        json={"display_name": "Otro", "photo_url": photo_url},
        headers=headers,
    )

    body = response.json()
    assert (response.status_code, body["type"]) == (400, "photo_not_an_image")
    assert body["title"] == "La foto debe ser una imagen JPEG, PNG o WebP"
    me = (await client.get("/api/v1/auth/me", headers=headers)).json()
    assert (me["display_name"], me["photo_url"]) == ("Daniel", kept)


@pytest.mark.asyncio
async def test_a_photo_saved_before_the_rule_is_kept(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    token = await _register(client)
    headers = {"Authorization": f"Bearer {token}"}
    await db_session.execute(update(User).values(photo_url="https://example.com/old.jpg"))

    response = await client.patch(
        "/api/v1/me/profile", json={"display_name": "Daniel H."}, headers=headers
    )

    assert response.status_code == 200
    assert response.json()["photo_url"] == "https://example.com/old.jpg"
