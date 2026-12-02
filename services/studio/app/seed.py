"""Explicit, idempotent local fixture seeding. Run only after schema migration.

SEED_ADMIN_PASSWORD is required. Existing credentials and edited Contexts are
never replaced by reseeding. No password is committed or printed.
"""
from __future__ import annotations

import copy
import json
import os
from typing import Any

from sqlalchemy import select

from app.application.contexts import initial_assembly, put_document
from app.auth import hash_password
from app.config import Settings
from app.contracts import validate
from app.db import ContextRecord, DocumentRecord, User, VersionRecord, audit, database
from app.infrastructure.database import BusinessUnitRecord, OrganizationRecord, SourceMembershipRecord


def seed(settings: Settings) -> None:
    if settings.environment not in {"development", "test"}:
        raise RuntimeError("Demo seeding is permitted only in development or test environments")
    password = os.environ.get("SEED_ADMIN_PASSWORD", "")
    if not password:
        raise RuntimeError("Set SEED_ADMIN_PASSWORD explicitly before seeding local identities")
    payload = json.loads(settings.seed_path.read_text())
    if "contexts" not in payload:
        raise RuntimeError("Seed fixture must contain contexts")
    engine, factory = database(settings.database_url)
    with factory.begin() as db:
        shared = {"password": password, "mustChangePassword": False}
        users: list[dict[str, Any]] = [
            {**shared, "id": "usr_admin", "email": os.environ.get("SEED_ADMIN_EMAIL", "admin@context.local"),
             "name": "Context administrator", "roles": ["admin"], "domains": ["HR", "Finance", "IT"]},
            {**shared, "id": "usr_owner", "email": "owner@context.local", "name": "Context owner",
             "roles": ["context_owner", "policy_owner"], "domains": ["HR", "IT"]},
            {**shared, "id": "usr_reviewer", "email": "reviewer@context.local", "name": "Policy reviewer",
             "roles": ["reviewer", "policy_owner"], "domains": ["HR", "IT"]},
            {**shared, "id": "usr_data", "email": "data@context.local", "name": "Data owner",
             "roles": ["data_owner"], "domains": ["HR", "IT"]},
        ]
        for employee in payload.get("employees", []):
            users.append({**shared, "id": "usr_" + employee["id"],
                          "email": employee["name"].split()[0].lower() + "@context.local",
                          "name": employee["name"], "employeeId": employee["id"],
                          "roles": ["asker"], "domains": ["HR"]})
        users.extend(json.loads(os.environ.get("SEED_USERS", "[]")))
        if not db.get(OrganizationRecord, "org_local"):
            db.add(OrganizationRecord(id="org_local", name="Local organization"))
            db.flush()
        if not db.get(BusinessUnitRecord, "bu_default"):
            db.add(BusinessUnitRecord(id="bu_default", organization_id="org_local", name="Default business unit"))
            db.flush()
        new_users: list[User] = []
        for value in users:
            if not db.scalar(select(User).where(User.email == value["email"].lower())):
                new_user = User(id=value["id"], email=value["email"].lower(), name=value["name"],
                            employee_id=value.get("employeeId"), password_hash=hash_password(value.get("password", password)),
                            roles=value["roles"], domains=value["domains"], active=True,
                            must_change_password=value.get("mustChangePassword", True))
                db.add(new_user)
                new_users.append(new_user)
        db.flush()
        # Explicit local seeding grants only newly created demo identities. Reseeding
        # cannot recreate a deleted/revoked membership for an existing identity.
        for new_user in new_users:
            for domain in dict.fromkeys(new_user.domains):
                db.add(SourceMembershipRecord(user_id=new_user.id, organization_id="org_local",
                    business_unit_id="bu_default", domain=domain, active=True))
        db.flush()
        from app.application.machine_clients import sync_user_principal
        for user in db.scalars(select(User)):
            sync_user_principal(db, user)
        types = {"kps": "Kp", "dataProducts": "DataProduct", "glossary": "GlossaryTerm", "employees": "Employee",
                 "inbox": "InboxItem"}
        for kind, type_name in types.items():
            for original in payload.get(kind, []):
                value = copy.deepcopy(original)
                if kind == "dataProducts":
                    from app.application.catalog_views import mask_product
                    value = mask_product(value)
                validate(type_name, value)
                if db.get(DocumentRecord, f"{kind}:{value['id']}"):
                    continue
                domain = value.get("domain", "Finance" if value["id"] == "dp_payroll" else "HR")
                owner_id = "usr_reviewer" if kind == "kps" else "usr_data" if kind == "dataProducts" else "usr_owner"
                if kind == "employees":
                    owner_id = "usr_" + value["id"]
                put_document(db, kind, value["id"], value, domain, owner_id)
                if kind == "kps":
                    put_document(db, "kpVersions", f"{value['id']}@{value['version']}", value, domain, owner_id)
        for value in payload.get("kpVersions", []):
            validate("Kp", value)
            key = f"{value['id']}@{value['version']}"
            if not db.get(DocumentRecord, f"kpVersions:{key}"):
                put_document(db, "kpVersions", key, value, value["domain"], "usr_reviewer")
        from app.application.knowledge import capture_anchor
        # Explicit seed invocation can attest only a full canonical match. A
        # changed review date/state or unknown legacy payload is not reconstructed.
        trusted = {(kp["id"], kp["version"]): kp for kp in payload.get("kps", []) + payload.get("kpVersions", [])}
        for (kp_id, kp_version), original in trusted.items():
            snapshot = db.get(DocumentRecord, f"kpVersions:{kp_id}@{kp_version}")
            if snapshot and snapshot.document == original:
                capture_anchor(db, original, snapshot.domain, snapshot.owner_id, origin="seed")
        db.flush()
        for value in payload["contexts"]:
            validate("Context", value)
            if db.get(ContextRecord, value["id"]):
                continue
            owner_id = "usr_admin" if value["domain"] == "Finance" else "usr_owner"
            row = ContextRecord(id=value["id"], domain=value["domain"], owner_id=owner_id,
                                live_version=value.get("liveVersion"), current_version=value["version"],
                                document=copy.deepcopy(value))
            db.add(row)
            db.flush()
            assembly = initial_assembly(db, value, payload.get("examples", {}).get(value["id"], []))
            assembly["steps"]["describe"] = {"sampleQuestions": [
                value["question"], "Which rules and conditions apply to this request?",
                "What missing facts would prevent this Context from answering?",
            ]}
            db.add(VersionRecord(id=f"{row.id}@{value['version']}", context_id=row.id,
                                 version=value["version"], state=value["state"], revision=1,
                                 document=copy.deepcopy(value), assembly=assembly))
            audit(db, "seed", "context.seeded", row.id, row.domain, {"fixture": True})
        defaults = {"reviewDays": 90, "maxChainDepth": 2, "autoAcceptRegistryMappings": False,
                    "agentsEnabled": True, "egressEnabled": False, "agentAdapter": "deterministic-development"}
        if not db.get(DocumentRecord, "settings:defaults"):
            put_document(db, "settings", "defaults", defaults, "", "usr_admin")
        audit(db, "seed", "fixtures.seeded", "local-demo", "", {"contexts": len(payload["contexts"])})
    engine.dispose()


if __name__ == "__main__":
    seed(Settings.from_env())
    print("Local fixtures ready. Existing credentials and Context edits were preserved.")
