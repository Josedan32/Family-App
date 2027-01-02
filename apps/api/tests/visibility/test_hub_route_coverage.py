"""Every personal hub route is guarded (docs/visibility-rules.md §5.5).

`/me` is exempt from the visibility coverage test because a member always sees
their own data. The hub needs its own guard: it can be closed for one person.
"""

from fastapi.dependencies.models import Dependant

from family_api.security.hub import hub_member

from .test_route_coverage import _effective_routes


def _is_guarded(dependant: Dependant) -> bool:
    if dependant.call is hub_member:
        return True
    return any(_is_guarded(sub) for sub in dependant.dependencies)


def test_every_hub_route_requires_hub_access() -> None:
    routes = [r for r in _effective_routes() if r.path.startswith("/api/v1/me/hub")]

    assert routes, "no hub routes found: this guard would pass vacuously"
    offenders = [r.path for r in routes if not _is_guarded(r.dependant)]
    assert offenders == []


def test_the_guard_sees_every_gym_route() -> None:
    gym = "/api/v1/me/hub/gym"
    found = {
        (method, r.path.removeprefix(gym))
        for r in _effective_routes() if r.path.startswith(gym)
        for method in r.methods
    }
    assert found == {
        ("GET", "/exercises"), ("POST", "/exercises"),
        ("GET", "/exercises/{exercise_key}/guide"),
        ("GET", "/exercises/{ref}"), ("GET", "/exercises/{ref}/progress"),
        ("GET", "/progress"),
        ("PATCH", "/exercises/{exercise_id}"), ("DELETE", "/exercises/{exercise_id}"),
        ("GET", "/routines"),
        ("PUT", "/routines/{routine_id}"), ("DELETE", "/routines/{routine_id}"),
        ("GET", "/sessions"), ("GET", "/sessions/active"),
        ("GET", "/sessions/{session_id}"), ("PUT", "/sessions/{session_id}"),
        ("DELETE", "/sessions/{session_id}"),
        ("GET", "/settings"), ("PUT", "/settings"),
    }


def test_the_guard_sees_every_travel_route() -> None:
    travel = "/api/v1/me/hub/travel"
    found = {
        (method, r.path.removeprefix(travel))
        for r in _effective_routes() if r.path.startswith(travel)
        for method in r.methods
    }
    assert found == {
        ("GET", "/places"), ("POST", "/places"),
        ("PATCH", "/places/{place_id}"), ("DELETE", "/places/{place_id}"),
    }


def test_the_guard_sees_every_list_route() -> None:
    lists = "/api/v1/me/hub/lists"
    found = {
        (method, r.path.removeprefix(lists))
        for r in _effective_routes() if r.path.startswith(lists)
        for method in r.methods
    }
    assert found == {
        ("GET", ""), ("POST", ""), ("PATCH", "/{list_id}"), ("DELETE", "/{list_id}"),
        ("POST", "/{list_id}/items"),
        ("PATCH", "/{list_id}/items/{item_id}"), ("DELETE", "/{list_id}/items/{item_id}"),
    }


def test_the_guard_sees_every_area_and_note_route() -> None:
    hub = "/api/v1/me/hub"
    found = {
        (method, r.path.removeprefix(hub))
        for r in _effective_routes() if r.path.startswith((f"{hub}/areas", f"{hub}/notes"))
        for method in r.methods
    }
    assert found == {
        ("GET", "/areas"), ("POST", "/areas"),
        ("PATCH", "/areas/{area_id}"), ("DELETE", "/areas/{area_id}"),
        ("GET", "/notes"), ("POST", "/notes"), ("GET", "/notes/{note_id}"),
        ("PATCH", "/notes/{note_id}"), ("DELETE", "/notes/{note_id}"),
        ("GET", "/notes/trash"), ("POST", "/notes/{note_id}/move"),
        ("POST", "/notes/{note_id}/duplicate"), ("POST", "/notes/{note_id}/restore"),
        ("DELETE", "/notes/{note_id}/permanent"),
    }


def test_the_guard_sees_every_plan_route() -> None:
    plan = "/api/v1/me/hub/plan"
    found = {
        (method, r.path.removeprefix(plan))
        for r in _effective_routes() if r.path.startswith(plan)
        for method in r.methods
    }
    assert found == {
        ("GET", ""), ("POST", "/start"), ("POST", "/preview"),
        ("POST", "/lines"), ("PUT", "/lines/{line_id}"), ("DELETE", "/lines/{line_id}"),
        ("PUT", "/sections"), ("PUT", "/movements/{source}/{movement_id}"),
        ("GET", "/subcategories"), ("POST", "/subcategories"),
        ("PATCH", "/subcategories/{subcategory_id}"),
        ("DELETE", "/subcategories/{subcategory_id}"),
    }
