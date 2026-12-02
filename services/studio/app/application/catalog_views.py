"""Authoritative ownership metadata and safe sample projections."""
import copy

from app.db import DocumentRecord
from app.types import JsonObject


def mask_product(product: JsonObject) -> JsonObject:
    value = copy.deepcopy(product)
    for table in value.get("tables", []):
        for field in table.get("fields", []):
            if field.get("pii"):
                field["samples"] = ["***" for _ in field.get("samples", [])]
    return value


def public_catalog(record: DocumentRecord) -> JsonObject:
    value = mask_product(record.document) if record.kind == "dataProducts" else copy.deepcopy(record.document)
    return {**value, "domain": record.domain, "ownerId": record.owner_id}
