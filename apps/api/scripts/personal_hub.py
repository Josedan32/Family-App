"""Close the personal hub for one person, or open it again. Everyone starts with it.

    python scripts/personal_hub.py --email someone@example.com --disable
    python scripts/personal_hub.py --email someone@example.com --enable

Acts on DATABASE_URL. No endpoint writes the flag.
"""

import argparse
import asyncio
import sys

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.user import User
from family_api.db.session import get_session_factory


async def set_hub_access(session: AsyncSession, email: str, enabled: bool) -> bool:
    """False when nobody has that email."""
    user = await session.scalar(select(User).where(User.email == email))
    if user is None:
        return False
    user.personal_hub_enabled = enabled
    await session.flush()
    return True


async def _run(email: str, enabled: bool) -> int:
    async with get_session_factory()() as session:
        if not await set_hub_access(session, email, enabled):
            print("No user has that email.", file=sys.stderr)
            return 1
        await session.commit()
    print(f"Personal hub {'enabled' if enabled else 'disabled'}.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--email", required=True)
    switch = parser.add_mutually_exclusive_group(required=True)
    switch.add_argument("--enable", action="store_true")
    switch.add_argument("--disable", action="store_true")
    args = parser.parse_args()
    return asyncio.run(_run(args.email, args.enable))


if __name__ == "__main__":
    sys.exit(main())
