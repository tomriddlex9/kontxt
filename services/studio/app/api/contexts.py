"""Persisted, authenticated Studio API. Rules execute exclusively in the Go runtime."""

import copy
import os
from datetime import date, timedelta
from typing import Annotated

from fastapi import Depends, FastAPI
from packaging.version import InvalidVersion, Version
from sqlalchemy.orm import Session

from app.api.models import (
    BindingsBody,
    CreateBody,
    StepBody,
)
from app.application.contexts import (
    context,
    document,
    identity,
    initial_assembly,
    readiness,
    serialize_context,
    update_step,
    version,
)
from app.application.read_models import context_list
from app.auth import (
    can_manage,
    fail,
    visible_domain,
)
from app.config import Settings
from app.contracts import validate
from app.db import (
    ContextRecord,
    User,
    VersionRecord,
    audit,
)
from app.types import GetDb, GetUser, Internal, JsonObject


def install_contexts_routes(app: FastAPI, settings: Settings, get_db: GetDb, get_user: GetUser, internal: Internal) -> None:
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    @app.get("/v1/contexts")
    def list_contexts(
        db: Db, user: CurrentUser, state: str | None = None, domain: str | None = None, q: str = ""
    ) -> list[JsonObject]:
        return context_list(db, user, state, domain, q)

    @app.post("/v1/contexts", status_code=201)
    def create_context(body: CreateBody, db: Db, user: CurrentUser) -> JsonObject:
        if body.source not in {"question", "knowledge", "template"}:
            fail(422, "invalid_source", "Start from a question, Knowledge Products or a template")
        if not visible_domain(user, body.domain) or not (
            {"admin", "domain_admin", "context_owner"} & set(user.roles)
        ):
            fail(403, "owner_required", "A Context owner in this domain must create the Context")
        pins, products = [], []
        template = None
        if body.source == "template":
            if not body.templateId:
                fail(422, "template_required", "Choose a Context template")
            template = context(db, body.templateId, user)
            template_value = version(db, template).document
            pins, products = copy.deepcopy(template_value["pins"]), template_value["dataProducts"]
        else:
            for kp_id in body.kpIds:
                kp = document(db, "kps", kp_id)
                if not kp or not visible_domain(user, kp.domain) or kp.document["state"] != "live":
                    fail(422, "invalid_pin", "Choose accessible Live Knowledge Products")
                pins.append(
                    {
                        "kpId": kp_id,
                        "version": kp.document["version"],
                        "ruleIds": [r["id"] for r in kp.document["rules"]],
                    }
                )
        defaults = document(db, "settings", "defaults")
        review_days = defaults.document.get("reviewDays", 90) if defaults else 90
        value = {
            "id": identity("ctx_"),
            "name": body.name.strip(),
            "question": body.question.strip(),
            "domain": body.domain,
            "owner": user.name,
            "state": "draft",
            "version": "0.1.0",
            "outcomeType": "eligibility",
            "outcomes": ["Yes", "Yes, with conditions", "No", "Can't decide"],
            "inputs": ["Employee"],
            "askers": ["Employees (about themselves)"],
            "callers": [],
            "pins": pins,
            "dataProducts": products,
            "examples": {"pass": 0, "total": 0},
            "cantDecideRate": 0,
            "answers7d": [0] * 7,
            "reviewBy": (date.today() + timedelta(days=review_days)).isoformat(),
        }
        if template:
            for field in ("outcomeType", "outcomes", "inputs", "askers"):
                value[field] = copy.deepcopy(template_value[field])
        validate("Context", value)
        row = ContextRecord(
            id=value["id"],
            domain=body.domain,
            owner_id=user.id,
            current_version=value["version"],
            live_version=None,
            document=value,
        )
        db.add(row)
        db.flush()
        assembly = initial_assembly(db, value)
        if template:
            source_assembly = copy.deepcopy(version(db, template).assembly)
            assembly["examples"] = source_assembly.get("examples", [])
            if not assembly["examples"]:
                from app.application.templates import authored_examples
                assembly["examples"] = authored_examples(settings, template.id)
            assembly["mappings"] = source_assembly.get("mappings", assembly["mappings"])
            if not defaults or not defaults.document.get("autoAcceptRegistryMappings", False):
                for mapping in assembly["mappings"].values():
                    if mapping["status"] == "confirmed":
                        mapping["status"] = "suggested"
            assembly["steps"] = source_assembly.get("steps", {})
        assembly["describeAccepted"] = False
        assembly["steps"]["describe"] = {
            **assembly["steps"].get("describe", {}),
            "sampleQuestions": [body.question],
            **({"templateId": body.templateId} if template else {}),
        }
        proposal = {
            "id": identity("prop_"),
            "agent": "intent-development",
            "subject": row.id,
            "payload": {"name": value["name"], "question": value["question"]},
            "reason": "Prepared by the explicit deterministic development adapter from your supplied question",
            "confidence": "low",
            "outcome": "open",
        }
        assembly["proposals"] = [proposal]
        new_version = VersionRecord(
            id=f"{row.id}@0.1.0",
            context_id=row.id,
            version="0.1.0",
            state="draft",
            revision=1,
            document=value,
            assembly=assembly,
        )
        db.add(new_version)
        audit(db, user.id, "context.created", row.id, row.domain, {"source": body.source})
        db.flush()
        if settings.environment != "test" and os.environ.get("WORKFLOWS_ENABLED", "false").lower() == "true" and (not defaults or defaults.document.get("agentsEnabled", True)):
            from app.workflows.jobs import enqueue

            enqueue(db, row, new_version, user)
        return serialize_context(db, row, user, detail=True)

    @app.get("/v1/contexts/{context_id}")
    def get_context(context_id: str, db: Db, user: CurrentUser, v: str | None = None) -> JsonObject:
        row = context(db, context_id, user)
        if v and not can_manage(user, row.domain) and v != row.live_version:
            fail(403, "version_forbidden", "Only a Live version is available to your role")
        return serialize_context(db, row, user, detail=True, requested_version=v)

    @app.post("/v1/contexts/{context_id}/versions/{version_id}:working-copy", status_code=201)
    def working_copy(context_id: str, version_id: str, db: Db, user: CurrentUser) -> JsonObject:
        row = context(db, context_id, user, edit=True)
        source = version(db, row, version_id)
        current = version(db, row)
        if source.state == "retired" or current.state == "retired":
            fail(409, "context_retired", "Retired Contexts are read-only. Clone it to start a new Context")
        if current.state in {"draft", "suggested", "in_review"}:
            return serialize_context(db, row, user, detail=True)
        try:
            parsed = Version(source.version)
            number = f"{parsed.major}.{parsed.minor + 1}.0"
        except InvalidVersion:
            fail(422, "invalid_version", "The published Context version must use semantic versioning")
        while db.get(VersionRecord, f"{row.id}@{number}"):
            parsed = Version(number)
            number = f"{parsed.major}.{parsed.minor + 1}.0"
        value = {**copy.deepcopy(source.document), "version": number, "state": "draft"}
        assembly = copy.deepcopy(source.assembly)
        assembly.update(revision=1, tests=None, submitted=False, approvals=[], proposals=[])
        db.add(
            VersionRecord(
                id=f"{row.id}@{number}",
                context_id=row.id,
                version=number,
                state="draft",
                revision=1,
                document=value,
                assembly=assembly,
            )
        )
        row.current_version = number
        audit(db, user.id, "context.working_copy_created", f"{row.id}@{number}", row.domain)
        db.flush()
        return serialize_context(db, row, user, detail=True)

    @app.patch("/v1/contexts/{context_id}/versions/{version_id}/{step}")
    def patch_step(context_id: str, version_id: str, step: str, body: StepBody, db: Db, user: CurrentUser) -> JsonObject:
        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id, edit=True)
        update_step(db, row, v, user, step, body.patch, body.revision)
        db.flush()
        return serialize_context(db, row, user, detail=True, requested_version=v.version)

    @app.get("/v1/contexts/{context_id}/versions/{version_id}/readiness")
    def get_readiness(context_id: str, version_id: str, db: Db, user: CurrentUser) -> JsonObject:
        row = context(db, context_id, user)
        if not can_manage(user, row.domain):
            fail(
                403,
                "design_role_required",
                "A Context owner or scoped reviewer must inspect Assembly readiness",
            )
        return readiness(db, row, version(db, row, version_id))

    @app.get("/v1/contexts/{context_id}/versions/{version_id}/bindings")
    def get_bindings(context_id: str, version_id: str, db: Db, user: CurrentUser) -> list[JsonObject]:
        row = context(db, context_id, user)
        if not can_manage(user, row.domain):
            fail(
                403, "design_role_required", "A Context owner or scoped reviewer must inspect draft bindings"
            )
        return list(version(db, row, version_id).assembly["mappings"].values())

    @app.put("/v1/contexts/{context_id}/versions/{version_id}/bindings")
    def set_bindings(context_id: str, version_id: str, request_body: BindingsBody, db: Db, user: CurrentUser) -> JsonObject:
        body = request_body.model_dump(exclude_none=True)
        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id, edit=True)
        bindings = body.get("bindings", [])
        if not isinstance(bindings, list):
            fail(422, "invalid_bindings", "Bindings must be a list of mappings")
        for mapping in bindings:
            validate("Mapping", mapping)
        mappings = {m.get("termId", ""): m for m in bindings}
        if len(mappings) != len(bindings):
            fail(422, "duplicate_bindings", "Provide one mapping per term")
        update_step(db, row, v, user, "data", {"mappings": mappings}, body.get("revision"))
        return serialize_context(db, row, user, detail=True, requested_version=v.version)
