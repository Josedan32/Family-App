from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field, field_validator


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)
    display_name: str = Field(min_length=1, max_length=120)
    invite_code: str | None = Field(default=None, max_length=64)

    @field_validator("invite_code")
    @classmethod
    def _blank_is_none(cls, code: str | None) -> str | None:
        return (code or "").strip() or None


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class RefreshRequest(BaseModel):
    refresh_token: str


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class UserResponse(BaseModel):
    """Deliberately excludes password_hash. Never widen this model."""

    id: UUID
    email: str
    display_name: str
    photo_url: str | None
    birth_date: date | None
    age: int | None
    personal_hub_enabled: bool
    # `pending` is someone new; `offered`, someone from before the welcome.
    welcome: Literal["pending", "offered", "done"]


class EndWelcomeRequest(BaseModel):
    state: Literal["done"]


class UpdateProfileRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=120)
    photo_url: str | None = None
    birth_date: date | None = None


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(min_length=12, max_length=128)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str = Field(min_length=12, max_length=128)
