"""Assembly proposals and operational proposals have separate immutable boundaries."""
import copy

from sqlalchemy.orm import Session

from app.application.contexts import LIVE_STATES, put_document
from app.auth import fail
from app.db import ContextRecord, VersionRecord
from app.types import JsonObject


def store_proposals(db: Session, row: ContextRecord, version: VersionRecord, proposals: list[JsonObject]) -> None:
    if version.state in LIVE_STATES:
        if any(proposal["agent"] != "triage" for proposal in proposals):
            fail(409, "immutable_version", "Only operational triage proposals can be attached to a Live Context")
        for proposal in proposals:
            put_document(db, "operational_proposals", proposal["id"],
                         {"contextId": row.id, "version": version.version, "proposal": proposal}, row.domain, row.owner_id)
    elif version.state in {"draft", "suggested"}:
        assembly = copy.deepcopy(version.assembly)
        assembly["proposals"] = [*assembly.get("proposals", []), *proposals]
        version.assembly = assembly
    else:
        fail(409, "version_not_editable", "Proposals require an editable draft or a Live operational triage run")
