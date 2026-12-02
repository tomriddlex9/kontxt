"""Persisted, authenticated Studio API. Rules execute exclusively in the Go runtime."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from app.application.contexts import (
    docs,
)
from app.application.read_models import context_list, glossary_list, inbox_list, run_list
from app.auth import (
    can_preview,
    public_user,
)
from app.contracts import validate
from app.db import (
    User,
)


def install_bootstrap_routes(app, settings, get_db, get_user, internal):
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    @app.get("/v1/bootstrap")
    def bootstrap(db: Db, user: CurrentUser):
        employees = docs(db, "employees", user)
        if not can_preview(user, "HR"):
            employees = [x for x in employees if x["id"] == user.employee_id]
        value = {
            "contexts": context_list(db, user),
            "kps": docs(db, "kps", user),
            "dataProducts": docs(db, "dataProducts", user),
            "glossary": glossary_list(db, user),
            "employees": employees,
            "inbox": inbox_list(db, user),
            "runs": run_list(db, user),
            "user": public_user(user),
        }
        return validate("Bootstrap", value)
