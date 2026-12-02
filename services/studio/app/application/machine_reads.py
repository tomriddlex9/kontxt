"""Current machine authority may recover only that same principal's saved run."""
from collections.abc import Callable

import jwt
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import load_pem_private_key
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.auth import fail
from app.config import Settings
from app.contracts import validate
from app.db import ApiClientRecord, PrincipalRecord, RunRecord, audit
from app.types import JsonObject


def machine_run(db: Session, settings: Settings, token: str, run_id: str,
                before_read: Callable[[ApiClientRecord], None] | None = None) -> JsonObject:
    try:
        private_key = load_pem_private_key(settings.access_private_key_path.read_bytes(), password=None)
        if not isinstance(private_key, Ed25519PrivateKey):
            fail(503, "verification_key_unavailable", "The machine token verification key is unavailable")
        key = private_key.public_key()
    except (OSError, ValueError, TypeError):
        fail(503, "verification_key_unavailable", "The machine token verification key is unavailable")
    try:
        header = jwt.get_unverified_header(token)
        if header.get("kid") != "local-access" or header.get("alg") != "EdDSA":
            raise jwt.InvalidTokenError("untrusted signing key")
        claims = jwt.decode(token, key, algorithms=["EdDSA"], issuer="context-studio", audience="context-runtime",
                            options={"require": ["sub", "exp", "iat", "nbf", "iss", "aud", "caller_kind",
                                                 "grant_version", "domains", "allowed_contexts", "employee_ids", "roles"]})
    except jwt.PyJWTError:
        fail(401, "invalid_machine_token", "A valid current machine access token is required")
    if (not isinstance(claims["sub"], str) or claims["caller_kind"] not in ("app", "agent")
            or claims["roles"] != [] or any(key in claims for key in ("preview", "preview_as", "mode"))
            or type(claims["grant_version"]) is not int
            or any(type(claims[key]) not in (int, float) for key in ("exp", "iat", "nbf"))
            or any(not isinstance(claims[key], list) or not claims[key]
                   or not all(isinstance(value, str) for value in claims[key])
                   for key in ("domains", "allowed_contexts", "employee_ids"))):
        fail(403, "machine_scope_forbidden", "This endpoint requires an explicitly scoped machine identity")
    client = db.scalar(select(ApiClientRecord).where(ApiClientRecord.id == claims["sub"]).with_for_update())
    principal = db.get(PrincipalRecord, claims["sub"]) if client else None
    if (not client or not principal or not principal.active or principal.kind != claims["caller_kind"]
            or client.grant_version != claims["grant_version"] or client.sync_status != "synced"
            or set(claims["domains"]) != set(client.domains)
            or set(claims["allowed_contexts"]) != set(client.context_ids)
            or set(claims["employee_ids"]) != set(client.employee_ids)):
        fail(403, "machine_grant_revoked", "This machine grant is inactive or has changed")
    if before_read is not None:
        before_read(client)
    db.info["identity"] = {"app.user_id": principal.id, "app.domains": ",".join(client.domains), "app.is_admin": "false"}
    if db.get_bind().dialect.name == "postgresql":
        for key, value in db.info["identity"].items():
            db.execute(text("SELECT set_config(:key,:value,true)"), {"key": key, "value": value})
    record = db.get(RunRecord, run_id)
    if (not record or record.caller_id != principal.id or record.domain not in client.domains
            or record.context_id not in client.context_ids or record.employee_id not in client.employee_ids
            or record.document["summary"]["mode"] != "live"):
        fail(403, "machine_run_forbidden", "This saved run is unavailable to this machine's current ownership and scopes")
    package: JsonObject = validate("ContextPackage", record.document["package"])
    audit(db, principal.id, "machine_run.read", record.id, record.domain,
          {"contextId": record.context_id, "version": record.version, "grantVersion": client.grant_version})
    return package
