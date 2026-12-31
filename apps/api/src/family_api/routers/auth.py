from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from family_api.config import get_settings
from family_api.db.models.user import User
from family_api.db.session import get_session, get_session_factory
from family_api.errors import EmailUnavailableError
from family_api.ids import new_id
from family_api.ratelimit import check_rate_limit
from family_api.schemas.auth import (
    ChangePasswordRequest,
    EndWelcomeRequest,
    ForgotPasswordRequest,
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    ResetPasswordRequest,
    TokenPair,
    UpdateProfileRequest,
    UserResponse,
)
from family_api.security.client_key import client_key
from family_api.security.deps import CurrentUser
from family_api.services import auth as auth_service
from family_api.services import password_reset
from family_api.services.email import EmailSender, get_email_sender, password_changed_email
from family_api.services.members import derive_age

router = APIRouter(prefix="/auth", tags=["auth"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]
SenderDep = Annotated[EmailSender | None, Depends(get_email_sender)]


def _profile(user: User) -> UserResponse:
    return UserResponse(
        id=user.id, email=user.email, display_name=user.display_name,
        photo_url=user.photo_url, birth_date=user.birth_date,
        age=derive_age(user.birth_date),
        personal_hub_enabled=user.personal_hub_enabled,
        welcome=user.welcome,
    )


def _limit_auth(request: Request) -> None:
    settings = get_settings()
    check_rate_limit(f"auth:{client_key(request)}", settings.rate_limit_auth_per_minute, 60)


def _limit_password_reset(request: Request, route: str) -> None:
    """Counted apart from `auth:`, so using it up never blocks signing in."""
    limit = get_settings().rate_limit_password_reset_per_minute
    check_rate_limit(f"{route}:{client_key(request)}", limit, 60)


def _require_sender(sender: SenderDep) -> EmailSender:
    """A dependency, so it answers before the submitted email is even read."""
    if sender is None:
        raise EmailUnavailableError
    return sender


def _notify_password_change(
    background: BackgroundTasks, sender: EmailSender | None, user: User
) -> None:
    if sender is None:
        return
    background.add_task(
        sender.send,
        password_changed_email(
            to=user.email,
            web_base_url=get_settings().web_base_url,
            idempotency_key=f"password-changed/{new_id()}",
        ),
    )


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(body: RegisterRequest, session: SessionDep, request: Request) -> TokenPair:
    _limit_auth(request)
    _, pair = await auth_service.register_user(
        session, body.email, body.password, body.display_name, body.invite_code
    )
    await session.commit()
    return pair


@router.post("/login")
async def login(body: LoginRequest, session: SessionDep, request: Request) -> TokenPair:
    _limit_auth(request)
    pair = await auth_service.login(session, body.email, body.password)
    await session.commit()
    return pair


@router.post("/refresh")
async def refresh(body: RefreshRequest, session: SessionDep) -> TokenPair:
    pair = await auth_service.rotate_refresh(session, body.refresh_token)
    await session.commit()
    return pair


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(body: RefreshRequest, session: SessionDep) -> None:
    await auth_service.revoke_refresh(session, body.refresh_token)
    await session.commit()


@router.get("/me")
async def me(user: CurrentUser) -> UserResponse:
    return _profile(user)


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    body: ChangePasswordRequest,
    user: CurrentUser,
    session: SessionDep,
    request: Request,
    sender: SenderDep,
    background: BackgroundTasks,
) -> None:
    _limit_auth(request)
    await auth_service.change_password(
        session, user, body.current_password, body.new_password
    )
    await session.commit()
    _notify_password_change(background, sender, user)


@router.post(
    "/forgot-password", status_code=status.HTTP_202_ACCEPTED, response_class=Response
)
async def forgot_password(
    body: ForgotPasswordRequest,
    request: Request,
    background: BackgroundTasks,
    sender: Annotated[EmailSender, Depends(_require_sender)],
    factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> None:
    """Never touches the database: the answer and its timing say nothing."""
    _limit_password_reset(request, "forgot-password")
    background.add_task(password_reset.send_reset_link, factory, sender, body.email)


@router.post("/reset-password", status_code=status.HTTP_204_NO_CONTENT)
async def reset_password(
    body: ResetPasswordRequest,
    session: SessionDep,
    request: Request,
    sender: SenderDep,
    background: BackgroundTasks,
) -> None:
    _limit_password_reset(request, "reset-password")
    user = await password_reset.reset_password(session, body.token, body.new_password)
    await session.commit()
    _notify_password_change(background, sender, user)


me_router = APIRouter(prefix="/me", tags=["profile"])


@me_router.patch("/profile")
async def update_profile(
    body: UpdateProfileRequest, user: CurrentUser, session: SessionDep
) -> UserResponse:
    await auth_service.update_profile(
        user,
        display_name=body.display_name,
        photo_url=body.photo_url,
        birth_date=body.birth_date,
    )
    await session.commit()
    return _profile(user)


@me_router.put("/welcome", status_code=status.HTTP_204_NO_CONTENT)
async def end_welcome(
    body: EndWelcomeRequest, user: CurrentUser, session: SessionDep
) -> None:
    user.welcome = body.state
    await session.commit()
