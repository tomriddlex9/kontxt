"""Validate shared synthetic fixtures against the canonical schema."""

import json
import runpy
from pathlib import Path

from jsonschema import Draft202012Validator

root = Path(__file__).resolve().parents[2]
schema = json.loads(
    (root / "packages/contracts/schemas/models.schema.json").read_text()
)
Draft202012Validator.check_schema(schema)
seed = json.loads((root / "db/seed/demo.json").read_text())
for collection, model in [
    ("contexts", "Context"),
    ("kps", "Kp"),
    ("dataProducts", "DataProduct"),
    ("glossary", "GlossaryTerm"),
    ("employees", "Employee"),
    ("inbox", "InboxItem"),
    ("runs", "Run"),
    ("testEmployees", "Employee"),
]:
    validator = Draft202012Validator({**schema, "$ref": "#/$defs/" + model})
    for value in seed[collection]:
        validator.validate(value)
lifecycle = json.loads((root / "db/seed/lifecycle.json").read_text())
context_validator = Draft202012Validator({**schema, "$ref": "#/$defs/Context"})
assert {item["state"] for item in lifecycle["contexts"]} == set(
    schema["$defs"]["ContextState"]["enum"]
)
assert len(lifecycle["contexts"]) == len(schema["$defs"]["ContextState"]["enum"])
for value in lifecycle["contexts"]:
    context_validator.validate(value)
    assert value["id"].startswith("fixture_lifecycle_") and not value["callers"]
    assert value["examples"] == {"pass": 0, "total": 0}
assert not (
    {item["id"] for item in lifecycle["contexts"]}
    & {item["id"] for item in seed["contexts"]}
)
runpy.run_path(str(root / "packages/contracts/tests/python/source_foundations.py"))[
    "check_source_foundations"
](root, schema)
print(
    "Canonical schemas, seed fixtures and generated source foundation models are valid."
)
