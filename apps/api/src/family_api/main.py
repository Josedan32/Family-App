from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from family_api.config import get_settings
from family_api.errors import register_error_handlers
from family_api.routers import (
    account,
    areas,
    auth,
    categories,
    chores,
    contributions,
    dashboard,
    data_export,
    gym,
    health,
    household_expenses,
    households,
    internal,
    lists,
    loans,
    me_finance,
    member_finance,
    modules,
    notes,
    notices,
    personal_hub,
    plan,
    recurring_rules,
    travel,
    visibility,
)

API_PREFIX = "/api/v1"


def create_app() -> FastAPI:
    settings = get_settings()
    in_production = settings.environment == "production"
    app = FastAPI(
        title="Orbit API",
        version="0.1.0",
        docs_url=None if in_production else "/docs",
        redoc_url=None if in_production else "/redoc",
        # Everywhere else `make api-types` reads it.
        openapi_url=None if in_production else "/openapi.json",
    )

    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    register_error_handlers(app)
    app.include_router(health.router, prefix=API_PREFIX)
    app.include_router(auth.router, prefix=API_PREFIX)
    app.include_router(auth.me_router, prefix=API_PREFIX)
    app.include_router(account.router, prefix=API_PREFIX)
    app.include_router(data_export.router, prefix=API_PREFIX)
    app.include_router(households.router, prefix=API_PREFIX)
    app.include_router(categories.router, prefix=API_PREFIX)
    app.include_router(modules.router, prefix=API_PREFIX)
    app.include_router(me_finance.router, prefix=API_PREFIX)
    app.include_router(recurring_rules.router, prefix=API_PREFIX)
    app.include_router(personal_hub.router, prefix=API_PREFIX)
    app.include_router(plan.router, prefix=API_PREFIX)
    app.include_router(notices.router, prefix=API_PREFIX)
    app.include_router(internal.router, prefix=API_PREFIX)
    app.include_router(gym.router, prefix=API_PREFIX)
    app.include_router(travel.router, prefix=API_PREFIX)
    app.include_router(lists.router, prefix=API_PREFIX)
    app.include_router(areas.router, prefix=API_PREFIX)
    app.include_router(notes.router, prefix=API_PREFIX)
    app.include_router(loans.router, prefix=API_PREFIX)
    app.include_router(visibility.router, prefix=API_PREFIX)
    app.include_router(member_finance.router, prefix=API_PREFIX)
    app.include_router(contributions.router, prefix=API_PREFIX)
    app.include_router(contributions.contributions_router, prefix=API_PREFIX)
    app.include_router(dashboard.router, prefix=API_PREFIX)
    app.include_router(household_expenses.router, prefix=API_PREFIX)
    app.include_router(chores.router, prefix=API_PREFIX)
    return app


app = create_app()
