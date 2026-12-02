"""Local saved-run retention; active operational evidence is preserved."""
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select

from app.db import DocumentRecord, RunRecord, audit


def prune_runs(db, retention_days=90, *, at=None, batch_size=1000):
    if not 1 <= retention_days <= 3650 or not 1 <= batch_size <= 1000:
        raise ValueError("Retention must be 1..3650 days and batches at most 1000")
    cutoff = ((at or datetime.now(UTC)) - timedelta(days=retention_days)).isoformat()
    protected = set()
    for record in db.scalars(select(DocumentRecord).where(DocumentRecord.kind.in_(
        ["exceptions", "subscriptions", "feedback"]
    ))):
        value = record.document
        active = ((record.kind == "exceptions" and value.get("status") != "fixed")
                  or (record.kind == "subscriptions" and value.get("status") == "active")
                  or (record.kind == "feedback" and value.get("status") == "open"))
        if active:
            protected.update(value.get(key) for key in ["runId", "lastRunId", "resolvedRunId"] if value.get(key))
    query = select(RunRecord).where(RunRecord.created_at < cutoff)
    if protected:
        query = query.where(RunRecord.id.not_in(protected))
    rows = list(db.scalars(query.order_by(RunRecord.created_at).limit(batch_size).with_for_update()))
    if rows:
        ids = [row.id for row in rows]
        db.execute(delete(RunRecord).where(RunRecord.id.in_(ids)))
        audit(db,"system:retention","runs.pruned","runs","",{
            "count":len(rows),"before":cutoff,"retentionDays":retention_days})
    return {"deleted":len(rows),"protected":len(protected),"batchFull":len(rows)==batch_size}
