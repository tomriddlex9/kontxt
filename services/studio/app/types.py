"""Types at JSON and dependency-injection boundaries.

JSON object fields remain dynamic until the canonical schema validates them;
database sessions, identities and service dependencies retain concrete types.
"""

from collections.abc import Callable, Iterator
from typing import Any, TypeAlias

from fastapi import Request
from sqlalchemy.orm import Session

from app.db import User

# Temporal 1.37's converter needs the concrete runtime generic, not TypeAliasType.
JsonObject: TypeAlias = dict[str, Any]  # noqa: UP040
type GetDb = Callable[[], Iterator[Session]]
type GetUser = Callable[[Request, Session], User]
type Internal = Callable[[Request, Session], None]
type AddInbox = Callable[[Session, str | None, str, str, str, str, str], JsonObject]
