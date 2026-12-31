from functools import lru_cache
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# libpq spellings that hosting dashboards put in the URL. asyncpg rejects both
# as unexpected keyword arguments; it spells the first one `ssl`.
_LIBPQ_ONLY_PARAMS = {"channel_binding"}


class Settings(BaseSettings):
    # "development" | "production". Guards anything that must never touch real
    # household data — the demo seed above all, which creates four accounts
    # with a password committed to this repository.
    environment: str = "development"
    database_url: str
    test_database_url: str = ""
    jwt_secret: str
    access_token_ttl_minutes: int = 15
    refresh_token_ttl_days: int = 30
    # How long a rotated refresh token still renews its session. A page load
    # sends several requests at once, all holding the same token.
    refresh_token_grace_seconds: int = 30
    password_reset_ttl_minutes: int = 30
    cors_origins: list[str] = []
    rate_limit_auth_per_minute: int = 10
    rate_limit_password_reset_per_minute: int = 30
    rate_limit_invite_per_hour: int = 20
    # Closed, only someone with an invitation code can create an account.
    registration_open: bool = False
    default_currency: str = "COP"
    default_timezone: str = "America/Bogota"
    # Email is off while any of these is empty. Only production sends for real.
    resend_api_key: str = ""
    email_from: str = ""
    web_base_url: str = ""
    # What the daily job must present. The job does not exist while it is empty.
    notices_job_secret: str = ""
    # Proves a request comes from the web, so the visitor's address it carries
    # is believed. While it is empty that address is ignored.
    web_proxy_secret: str = ""

    model_config = SettingsConfigDict(env_file=".env", case_sensitive=False, extra="ignore")

    @field_validator("database_url")
    @classmethod
    def _use_asyncpg(cls, url: str) -> str:
        """Accept the connection string exactly as the database host shows it."""
        parts = urlsplit(url)
        scheme = parts.scheme
        if scheme in ("postgres", "postgresql"):
            scheme = "postgresql+asyncpg"
        query = [
            ("ssl" if key == "sslmode" else key, value)
            for key, value in parse_qsl(parts.query)
            if key not in _LIBPQ_ONLY_PARAMS
        ]
        return urlunsplit(parts._replace(scheme=scheme, query=urlencode(query)))


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    if settings.environment == "production" and len(settings.jwt_secret) < 32:
        # Refuse to boot rather than sign a family's sessions with a key short
        # enough to be worth attacking. The example secret in .env.example is
        # 23 characters, and the test suite has been warning about it all along.
        raise ValueError(
            "JWT_SECRET must be at least 32 characters in production. Generate "
            'one with: python -c "import secrets; print(secrets.token_urlsafe(48))"'
        )
    return settings
