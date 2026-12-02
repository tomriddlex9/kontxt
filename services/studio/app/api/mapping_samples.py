"""Candidate mapping checks never save bindings or policy test evidence."""
from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from app.application.mapping_samples import sample_mapping
from app.db import User


def install_mapping_sample_routes(app, settings, get_db, get_user):
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    @app.post("/v1/contexts/{context_id}/versions/{version_id}/bindings/{term_id}:sample")
    def sample(context_id: str, version_id: str, term_id: str, body: dict, db: Db, user: CurrentUser):
        return sample_mapping(db, settings, user, context_id, version_id, term_id, body)
