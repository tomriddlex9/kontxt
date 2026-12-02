"""Scoped source metadata only; registration never asserts connector readiness."""

from __future__ import annotations

import base64
import binascii
import re
import unicodedata
import uuid
from urllib.parse import unquote, urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import fail
from app.contracts import validate
from app.db import User, audit, now
from app.infrastructure.database import (
    BusinessUnitRecord,
    OrganizationRecord,
    SourceConnectionRecord,
    SourceMembershipRecord,
)
from app.types import JsonObject

READ_ROLES = {"admin", "domain_admin", "context_owner", "policy_owner", "data_owner", "reviewer"}
WRITE_ROLES = {"admin", "domain_admin", "data_owner"}
CAPABILITIES = dict.fromkeys(("discovery", "profiling", "liveRead", "materialization",
                             "incrementalRefresh", "changeDataCapture", "timeTravel"), False)
_CREDENTIAL = re.compile(r"(?:password|passwd|token|secret|api[_-]?key|authorization)\s*[:=]", re.I)
_CREDENTIAL_URL = re.compile(r"[A-Za-z][A-Za-z0-9+.-]*://[^\s/]*@")
_SOURCE_ID = re.compile(r"source_[0-9a-f]{32}\Z")


def safe_configuration(configuration: JsonObject) -> None:
    """These are public metadata fields, never a credential transport."""
    for value in configuration.values():
        if isinstance(value, str):
            decoded = unquote(value)
            if (any(unicodedata.category(char).startswith("C") for char in decoded)
                    or _CREDENTIAL.search(decoded) or _CREDENTIAL_URL.search(decoded)):
                fail(422, "unsafe_source_configuration", "Provide nonsecret source metadata without control characters")
    if endpoint := configuration.get("endpoint"):
        try:
            parsed = urlsplit(unquote(endpoint))
            valid = (parsed.scheme == "https" and bool(parsed.hostname) and not parsed.username
                     and not parsed.password and not parsed.query and not parsed.fragment)
            _ = parsed.port
        except ValueError:
            valid = False
        if not valid:
            fail(422, "unsafe_source_configuration", "Use an HTTPS endpoint without credentials, query or fragment")


def public_source(row: SourceConnectionRecord) -> JsonObject:
    # Deliberate allowlist: no credential reference, private settings or evidence
    # may become public merely because an infrastructure model gains a field.
    return validate("SourceConnectionV2", {
        "schemaVersion": "2", "id": row.id, "name": row.name, "kind": row.kind,
        "scope": {"organizationId": row.organization_id, "businessUnitId": row.business_unit_id,
                  "domain": row.domain},
        "ownerId": row.owner_id, "configuration": row.configuration, "status": row.status,
        "credentialReferenceConfigured": False, "capabilities": dict(CAPABILITIES),
        "verification": {"local": {"status": "not_run"}, "live": {"status": "not_run"}},
        "createdAt": row.created_at, "updatedAt": row.updated_at,
    })


class SourceRegistry:
    def __init__(self, db: Session, user: User):
        self.db, self.user = db, user
        if not user.active or not READ_ROLES.intersection(user.roles):
            fail(403, "source_metadata_forbidden", "Source metadata requires a permitted business role")

    def memberships(self) -> list[SourceMembershipRecord]:
        return list(self.db.scalars(select(SourceMembershipRecord).where(
            SourceMembershipRecord.user_id == self.user.id, SourceMembershipRecord.active.is_(True),
            SourceMembershipRecord.domain.in_(self.user.domains),
        )))

    def require_scope(self, scope: JsonObject) -> None:
        if not any(m.organization_id == scope["organizationId"]
                   and m.business_unit_id == scope["businessUnitId"] and m.domain == scope["domain"]
                   for m in self.memberships()):
            fail(404, "source_scope_unavailable", "This source scope is unavailable")

    def require_write(self, owner_id: str) -> None:
        if not ({"admin", "domain_admin"}.intersection(self.user.roles)
                or ("data_owner" in self.user.roles and owner_id == self.user.id)):
            fail(403, "source_owner_required", "The source owner or scoped administrator must perform this command")

    def owners(self, scope: JsonObject) -> list[User]:
        candidates = self.db.scalars(select(User).join(SourceMembershipRecord,
            SourceMembershipRecord.user_id == User.id).where(
                SourceMembershipRecord.organization_id == scope["organizationId"],
                SourceMembershipRecord.business_unit_id == scope["businessUnitId"],
                SourceMembershipRecord.domain == scope["domain"],
                SourceMembershipRecord.active.is_(True), User.active.is_(True),
            ).order_by(User.name, User.id))
        return [u for u in candidates if "data_owner" in u.roles and scope["domain"] in u.domains]

    def scopes(self) -> JsonObject:
        items: list[JsonObject] = []
        for membership in self.memberships():
            organization = self.db.get(OrganizationRecord, membership.organization_id)
            unit = self.db.get(BusinessUnitRecord, membership.business_unit_id)
            if not organization or not unit or unit.organization_id != organization.id:
                continue
            scope = {"organizationId": organization.id, "businessUnitId": unit.id, "domain": membership.domain}
            owners = self.owners(scope)
            if "data_owner" in self.user.roles and not {"admin", "domain_admin"}.intersection(self.user.roles):
                owners = [owner for owner in owners if owner.id == self.user.id]
            items.append({"scope": scope, "organizationName": organization.name, "businessUnitName": unit.name,
                          "canCreate": bool(WRITE_ROLES.intersection(self.user.roles) and owners),
                          "owners": [{"id": owner.id, "name": owner.name} for owner in owners]})
        items.sort(key=lambda item: (item["scope"]["organizationId"], item["scope"]["businessUnitId"], item["scope"]["domain"]))
        return validate("SourceScopeOptionsV2", {"schemaVersion": "2", "items": items})

    def create(self, body: JsonObject) -> JsonObject:
        validate("SourceConnectionCreateV2", body)
        self.require_scope(body["scope"])
        self.require_write(body["ownerId"])
        if body["ownerId"] not in {owner.id for owner in self.owners(body["scope"])}:
            fail(422, "source_data_owner_required", "Assign an active data owner in this source scope")
        if "secretReference" in body:
            fail(501, "source_secret_store_unavailable", "Credential storage is not available in this milestone")
        safe_configuration(body["configuration"])
        if any(unicodedata.category(char).startswith("C") for char in body["name"]):
            fail(422, "invalid_source_name", "Provide a source name without control characters")
        row = SourceConnectionRecord(id="source_" + uuid.uuid4().hex, name=body["name"].strip(),
            kind=body["kind"], organization_id=body["scope"]["organizationId"],
            business_unit_id=body["scope"]["businessUnitId"], domain=body["scope"]["domain"],
            owner_id=body["ownerId"], configuration=dict(body["configuration"]), status="unconfigured",
            created_by=self.user.id)
        self.db.add(row)
        self.db.flush()
        audit(self.db, self.user.id, "source.registered", row.id, row.domain,
              {"organizationId": row.organization_id, "businessUnitId": row.business_unit_id,
               "kind": row.kind, "ownerId": row.owner_id})
        return public_source(row)

    def get(self, source_id: str, *, lock: bool = False) -> SourceConnectionRecord:
        if not _SOURCE_ID.fullmatch(source_id):
            fail(404, "source_unavailable", "This source is unavailable")
        query = select(SourceConnectionRecord).where(SourceConnectionRecord.id == source_id)
        if lock:
            query = query.with_for_update()
        row = self.db.scalar(query)
        if row:
            allowed = any(m.organization_id == row.organization_id and m.business_unit_id == row.business_unit_id
                          and m.domain == row.domain for m in self.memberships())
            if allowed:
                return row
        fail(404, "source_unavailable", "This source is unavailable")

    def disable(self, source_id: str) -> JsonObject:
        row = self.get(source_id, lock=True)
        self.require_write(row.owner_id)
        if row.status != "disabled":
            row.status, row.updated_at = "disabled", now()
            audit(self.db, self.user.id, "source.disabled", row.id, row.domain,
                  {"organizationId": row.organization_id, "businessUnitId": row.business_unit_id})
        return public_source(row)

    def list(self, *, limit: int, cursor: str | None, organization: str | None,
             business_unit: str | None, domain: str | None) -> JsonObject:
        after = ""
        if cursor is not None:
            try:
                if len(cursor) > 128:
                    raise ValueError
                after = base64.b64decode(cursor, altchars=b"-_", validate=True).decode("ascii")
                if not _SOURCE_ID.fullmatch(after):
                    raise ValueError
            except (ValueError, UnicodeError, binascii.Error):
                fail(422, "invalid_source_cursor", "Use the cursor returned by the source list")
        query = select(SourceConnectionRecord).join(SourceMembershipRecord,
            (SourceMembershipRecord.organization_id == SourceConnectionRecord.organization_id)
            & (SourceMembershipRecord.business_unit_id == SourceConnectionRecord.business_unit_id)
            & (SourceMembershipRecord.domain == SourceConnectionRecord.domain)).where(
                SourceMembershipRecord.user_id == self.user.id, SourceMembershipRecord.active.is_(True),
                SourceConnectionRecord.domain.in_(self.user.domains), SourceConnectionRecord.id > after)
        if organization:
            query = query.where(SourceConnectionRecord.organization_id == organization)
        if business_unit:
            query = query.where(SourceConnectionRecord.business_unit_id == business_unit)
        if domain:
            query = query.where(SourceConnectionRecord.domain == domain)
        rows = list(self.db.scalars(query.order_by(SourceConnectionRecord.id).limit(limit + 1)))
        result: JsonObject = {"schemaVersion": "2", "items": [public_source(row) for row in rows[:limit]]}
        if len(rows) > limit:
            result["nextCursor"] = base64.urlsafe_b64encode(rows[limit - 1].id.encode()).decode()
        return validate("SourceListV2", result)
