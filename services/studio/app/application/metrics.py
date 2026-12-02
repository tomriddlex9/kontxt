"""Operational read model from retained evidence, with a disclosed sample/window."""
import math
from collections import Counter
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.db import AgentEvent, DocumentRecord, RunRecord, VersionRecord
from app.domain.outcomes import outcome_key, outcome_status


def timestamp(value):
    try:
        parsed = datetime.fromisoformat(value)
        return parsed.astimezone(UTC) if parsed.tzinfo else None
    except (ValueError, TypeError):
        return None


def percentile(values, fraction):
    if not values:
        return None
    ordered = sorted(values)
    return round(ordered[max(0, math.ceil(len(ordered) * fraction) - 1)], 3)


def health_metrics(db, *, clock=None, limit=5000):
    end = clock or datetime.now(UTC)
    start = end - timedelta(days=7)
    rows = list(db.scalars(select(RunRecord).where(RunRecord.created_at >= start.isoformat())
                           .order_by(RunRecord.created_at.desc()).limit(limit + 1)))
    truncated = len(rows) > limit
    rows = rows[:limit]
    live, tests = [], []
    for row in rows:
        created = timestamp(row.created_at)
        if not created or not start <= created <= end:
            continue
        (live if row.document["summary"]["mode"] == "live" else tests).append(row)
    latencies, steps, outcomes, reasons, freshness, days = [], {}, {}, Counter(), {}, Counter()
    cant = 0
    for row in live:
        package = row.document["package"]
        latencies.append(row.document["summary"]["latencyMs"])
        days[row.created_at[:10]] += 1
        result = package["outcome"]
        status = outcome_status(result)
        cant += status == "cant_decide"
        key = outcome_key(result["type"], result["value"], status, result.get("unit"))
        entry = outcomes.setdefault(key, {"type": result["type"], "status": status, "value": result["value"],
                                         **({"unit": result["unit"]} if result.get("unit") is not None else {}), "count": 0})
        entry["count"] += 1
        for missing in package["missing"]:
            reasons[(missing["fact"], missing["owner"])] += 1
        for step in package["steps"]:
            key = (step["n"], step["label"], step["req"])
            entry = steps.setdefault(key, {"latencies": [], "errorCount": 0, "warningCount": 0})
            entry["latencies"].append(step["ms"])
            entry["errorCount"] += step["status"] in {"error", "fail"}
            entry["warningCount"] += step["status"] == "warn"
        for fact in package["facts"]:
            as_of = timestamp(fact["as_of"])
            if not as_of:
                continue
            entry = freshness.setdefault(fact["source"], {"samples": 0, "cachedCount": 0,
                                                         "oldest": as_of, "newest": as_of})
            entry["samples"] += 1
            entry["cachedCount"] += fact["cached"]
            entry["oldest"] = min(entry["oldest"], as_of)
            entry["newest"] = max(entry["newest"], as_of)
    agents, failures, proposed_ids = set(), set(), set()
    for event in db.scalars(select(AgentEvent).where(AgentEvent.created_at >= start.isoformat())):
        agents.add(event.run_id)
        if event.kind == "failed":
            failures.add(event.run_id)
        if event.kind == "proposal" and event.document.get("id"):
            proposed_ids.add(event.document["id"])
    proposals = {}
    for version in db.scalars(select(VersionRecord).where(VersionRecord.state != "test")):
        for proposal in version.assembly.get("proposals", []):
            if proposal["id"] in proposed_ids:
                proposals[proposal["id"]] = proposal
    for record in db.scalars(select(DocumentRecord).where(DocumentRecord.kind == "operational_proposals")):
        proposal = record.document["proposal"]
        if proposal["id"] in proposed_ids:
            proposals[proposal["id"]] = proposal
    accepted = sum(p["outcome"] in {"accepted", "changed"} for p in proposals.values())
    rejected = sum(p["outcome"] == "rejected" for p in proposals.values())
    egress = [record for record in db.scalars(select(DocumentRecord).where(DocumentRecord.kind == "egress"))
              if (received_at := timestamp(record.document.get("receivedAt"))) and start <= received_at <= end]
    received = [row.document["receivedAt"] for row in egress if row.document.get("receivedAt")]
    return {
        "windowStart": start.isoformat(), "windowEnd": end.isoformat(), "sampleLimit": limit, "truncated": truncated,
        "liveRuns": len(live), "testRuns": len(tests), "p50Ms": percentile(latencies, .5), "p95Ms": percentile(latencies, .95),
        "cantDecideRate": round(cant / len(live) * 100, 2) if live else 0,
        "runsByDay": [{"day": day, "count": count} for day, count in sorted(days.items())],
        "stepLatency": [{"n": key[0], "label": key[1], "requirement": key[2], "samples": len(value["latencies"]),
                         "p50Ms": percentile(value["latencies"], .5), "p95Ms": percentile(value["latencies"], .95),
                         "errorCount": value["errorCount"], "warningCount": value["warningCount"]}
                        for key, value in sorted(steps.items())],
        "outcomes": list(outcomes.values()),
        "missingReasons": [{"fact": key[0], "owner": key[1], "count": count} for key, count in reasons.most_common()],
        "freshness": [{"source": source, "samples": value["samples"], "cachedCount": value["cachedCount"],
                       "oldestAsOf": value["oldest"].isoformat(), "newestAsOf": value["newest"].isoformat(),
                       "maxAgeSeconds": round(max(0, (end - value["oldest"]).total_seconds()), 3)}
                      for source, value in sorted(freshness.items())],
        "agents": {"runs": len(agents), "failed": len(failures), "proposed": len(proposals), "accepted": accepted,
                   "rejected": rejected, "acceptanceRate": round(accepted / (accepted + rejected) * 100, 2) if accepted + rejected else None},
        "egress": {"applied": sum(r.document.get("status") == "applied" for r in egress),
                   "quarantined": sum(r.document.get("status") == "quarantined" for r in egress),
                   "lastReceivedAt": max(received) if received else None},
    }
