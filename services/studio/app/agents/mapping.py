"""Mapping agent: maps each glossary term to a field, a calculation or the
question. Baseline scoring = name similarity + type compatibility + reuse of
confirmed mappings. Production adds embeddings (pgvector) and column profiles."""
from __future__ import annotations

from difflib import SequenceMatcher
from typing import Any, Literal

from app.models import CatalogField, GlossaryTerm, Proposal, Target

from .base import Agent

STOP = {"the", "of", "a", "an", "and", "for", "requested", "status"}
QUESTION_HINTS = ("start date", "duration", "destination")


def _tokens(s: str) -> set[str]:
    return {w for w in s.lower().replace("_", " ").replace(".", " ").split() if w not in STOP}


def overlap(term: GlossaryTerm, field: CatalogField) -> float:
    a, b = _tokens(term.name), _tokens(field.name + " " + field.description)
    return len(a & b) / max(len(a), 1)


def score(term: GlossaryTerm, field: CatalogField) -> float:
    ov = overlap(term, field)
    fuzzy = SequenceMatcher(None, term.name.lower(), field.name.replace("_", " ")).ratio()
    type_ok = 1.0 if term.type == field.type or (term.type == "number" and field.type == "date") else 0.0
    return 0.55 * ov + 0.25 * fuzzy + 0.2 * type_ok


class MappingAgent(Agent):
    name = "mapping"
    step = "data"

    def run(self, context: dict[str, Any]) -> list[Proposal]:
        terms: list[GlossaryTerm] = context["terms"]
        catalog: list[CatalogField] = context["catalog"]
        confirmed: dict[str, Target] = context.get("registry", {})
        out: list[Proposal] = []
        for t in terms:
            if t.id in confirmed:
                out.append(Proposal(agent=self.name, subject=t.id, payload=confirmed[t.id].model_dump(), reason="Already confirmed in the glossary registry.", confidence="high"))
                continue
            if any(h in t.name.lower() for h in QUESTION_HINTS):
                out.append(Proposal(agent=self.name, subject=t.id, payload=Target(kind="question").model_dump(), reason="Belongs to the request, not to a stored record.", confidence="medium"))
                continue
            best = max(catalog, key=lambda f: score(t, f), default=None)
            s = score(t, best) if best else 0
            if best and "tenure" in t.name.lower() and best.type == "date":
                out.append(Proposal(agent=self.name, subject=t.id, payload=Target(kind="derived", expr=f"days_since({best.id})").model_dump(), reason=f"No tenure field; calculated from {best.name}.", confidence="medium"))
            elif best and s >= 0.45 and overlap(t, best) >= 0.5:  # weak matches stay unmapped: never guess
                conf: Literal["high", "medium"] = "high" if s >= 0.75 else "medium"
                out.append(Proposal(agent=self.name, subject=t.id, payload=Target(kind="field", field_id=best.id).model_dump(), reason=f"{'Same' if conf == 'high' else 'Similar'} name and compatible type ({best.type}).", confidence=conf))
            else:
                out.append(Proposal(agent=self.name, subject=t.id, payload=Target(kind="none").model_dump(), reason="No field found in any connected data product.", confidence="low"))
        return out
