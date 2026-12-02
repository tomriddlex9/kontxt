"""Measured local alerts delivered to the application's durable Inbox."""
import hashlib
import math
from collections import defaultdict
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.application.contexts import document, put_document
from app.application.notifications import add_inbox
from app.db import ContextRecord, DocumentRecord, RunRecord, User, VersionRecord, audit
from app.domain.outcomes import outcome_status


def check_alerts(db: Session, *, at: datetime | None = None) -> dict[str, int]:
    end = at or datetime.now(UTC)
    start = (end - timedelta(hours=1)).isoformat()
    hour = end.strftime("%Y-%m-%dT%H")
    alerts = 0

    def emit(key: str, owner_id: str | None, domain: str, title: str, reason: str, href: str) -> None:
        nonlocal alerts
        key = hashlib.sha256(f"{key}:{hour}".encode()).hexdigest()[:32]
        if document(db,"monitor_alerts",key):
            return
        notification = add_inbox(db,owner_id,domain,"review",title,reason,href)
        put_document(db,"monitor_alerts",key,{"inboxId":notification["id"],"at":end.isoformat()},domain,owner_id)
        audit(db,"system:monitor","monitor.alerted",key,domain,{"inboxId":notification["id"]})
        alerts += 1

    grouped: defaultdict[str, list[RunRecord]] = defaultdict(list)
    for run in db.scalars(select(RunRecord).where(RunRecord.created_at >= start,
        RunRecord.created_at <= end.isoformat(),RunRecord.document["summary"]["mode"].as_string()=="live")):
        grouped[run.context_id].append(run)
    for context_id,runs in grouped.items():
        row = db.get(ContextRecord,context_id)
        if not row:
            continue
        href = f"/contexts/{row.id}"
        cant = sum(outcome_status(run.document["package"]["outcome"])=="cant_decide" for run in runs)
        if cant / len(runs) > .05:
            emit("cant:"+row.id,row.owner_id,row.domain,"Can't decide rate exceeds 5%",
                 f"{cant} of {len(runs)} live runs in the last hour need missing facts or policy clarification",href)
        for kind,budget in [("structured",300),("ask",1500)]:
            values = sorted(run.document["summary"]["latencyMs"] for run in runs
                if bool(run.document["summary"].get("question")) == (kind=="ask"))
            if values and values[math.ceil(len(values)*.95)-1] > budget:
                emit(kind+":"+row.id,row.owner_id,row.domain,"Runtime latency exceeds its target",
                     f"The last hour's {kind} p95 exceeds {budget} ms across {len(values)} runs",href)
        if any(step["n"]==5 and step["status"]=="error" for run in runs for step in run.document["package"]["steps"]):
            emit("source:"+row.id,row.owner_id,row.domain,"A required data source failed",
                 "The gateway recorded a connector failure in the last hour. Review the run trace and source health",href)
    for row in db.scalars(select(ContextRecord).where(ContextRecord.live_version.is_not(None))):
        version = db.get(VersionRecord,f"{row.id}@{row.live_version}")
        if not version or version.state=="retired":
            continue
        for pin in version.document.get("pins",[]):
            snapshot = document(db,"kpVersions",f"{pin['kpId']}@{pin['version']}")
            if snapshot and snapshot.document.get("state")=="retired":
                emit("retired:"+row.id+":"+pin['kpId'],row.owner_id,row.domain,"A Live Context pins a retired policy",
                     "Create and test a working copy with an approved policy version; published pins were preserved",
                     f"/contexts/{row.id}")
    lagged = 0
    for record in db.scalars(select(DocumentRecord).where(DocumentRecord.kind=="egress")):
        value = record.document
        if value.get("status")!="applied" or not value.get("eventTime") or value.get("receivedAt","") < start:
            continue
        try:
            sent = datetime.fromisoformat(value["eventTime"].replace("Z","+00:00"))
            received = datetime.fromisoformat(value["receivedAt"])
            lagged += (received-sent).total_seconds() > 600
        except (ValueError,TypeError):
            continue
    if lagged:
        for admin in db.scalars(select(User).where(User.active.is_(True))):
            if "admin" in admin.roles:
                emit("egress:"+admin.id,admin.id,"","KP event delivery lag exceeds ten minutes",
                     f"{lagged} verified events received in the last hour arrived more than ten minutes after their signed event time",
                     "/settings")
    return {"alerts":alerts}
