"""Validate boundary documents against the committed canonical JSON Schema."""
from __future__ import annotations

import json
from functools import lru_cache

from jsonschema import Draft202012Validator, ValidationError

from app.auth import fail
from app.config import ROOT


@lru_cache(maxsize=1)
def schema() -> dict:
    return json.loads((ROOT / "packages/contracts/schemas/models.schema.json").read_text())


def validate(name: str, value):
    definition = {"$ref": f"#/$defs/{name}", "$defs": schema()["$defs"]}
    try:
        Draft202012Validator(definition).validate(value)
    except ValidationError as error:
        path = ".".join(str(x) for x in error.absolute_path) or "body"
        fail(422, "invalid_contract", f"{name} has an invalid {path}. Check the documented contract")
    return value
