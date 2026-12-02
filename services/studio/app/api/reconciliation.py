"""Administrative snapshot controls; credentials stay in server configuration."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from app.application.reconciliation import egress_status, reconcile
from app.auth import require_admin
from app.db import User


def install_reconciliation_routes(app, settings, get_db, get_user, add_inbox):
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    @app.get("/v1/settings/egress")
    def status(db: Db, user: CurrentUser):
        require_admin(user)
        return egress_status(db)

    @app.post("/v1/settings/egress:reconcile")
    def run_reconcile(db: Db, user: CurrentUser):
        require_admin(user)
        return reconcile(db, settings, add_inbox, user.id)
