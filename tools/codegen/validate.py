"""Validate shared synthetic fixtures against the canonical schema."""
import json
from pathlib import Path
from jsonschema import Draft202012Validator
root = Path(__file__).resolve().parents[2]
schema = json.loads((root/'packages/contracts/schemas/models.schema.json').read_text())
Draft202012Validator.check_schema(schema)
seed = json.loads((root/'db/seed/demo.json').read_text())
for collection, model in [('contexts','Context'),('kps','Kp'),('dataProducts','DataProduct'),('glossary','GlossaryTerm'),('employees','Employee'),('inbox','InboxItem'),('runs','Run'),('testEmployees','Employee')]:
    validator = Draft202012Validator({**schema, '$ref': '#/$defs/'+model})
    for value in seed[collection]:
        validator.validate(value)
print('Canonical schemas and all seed fixtures are valid.')
