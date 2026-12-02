"""Assembly proposals and operational proposals have separate immutable boundaries."""
import copy

from app.application.contexts import LIVE_STATES, put_document
from app.auth import fail


def store_proposals(db, row, version, proposals):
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
