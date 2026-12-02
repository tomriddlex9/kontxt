"""Authored local example candidates. These never count as executed test evidence."""
import copy
import json

from app.contracts import validate


def authored_examples(settings, template_id):
    if settings.environment not in {"development", "test"}:
        return []
    try:
        payload = json.loads(settings.seed_path.read_text())
    except (OSError, ValueError):
        return []
    examples = copy.deepcopy(payload.get("examples", {}).get(template_id, []))
    for example in examples:
        validate("Example", example)
    return examples
