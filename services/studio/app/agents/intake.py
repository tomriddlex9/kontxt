"""Intake agent: runs on every KP egress event. Extracts glossary terms and
proposes Context metadata. Deterministic baseline; approved model adapters may
refine names and add Context proposals in production."""
from __future__ import annotations

import re
from typing import Any

from app.models import KpVersion, Proposal

from .base import Agent

_TYPE_HINTS = [
    (re.compile(r"\b(date|start|end|joining)\b", re.I), "date"),
    (re.compile(r"\b(days|tenure|balance|amount|count|duration)\b", re.I), "number"),
    (re.compile(r"\b(status|type|category)\b", re.I), "enum"),
    (re.compile(r"\b(confirmation|certificate|document)\b", re.I), "text"),
]


def guess_type(term: str) -> str:
    for rx, t in _TYPE_HINTS:
        if rx.search(term):
            return t
    return "text"


def slug(s: str) -> str:
    return "g_" + re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")[:48]


class IntakeAgent(Agent):
    name = "intake"
    step = "egress"

    def run(self, context: dict[str, Any]) -> list[Proposal]:
        kp: KpVersion = context["kp"]
        terms: dict[str, dict[str, str]] = {}
        for info in kp.business_info:
            # "Employee service tenure and employment type" -> two terms
            for part in re.split(r"\s+and\s+(?=[a-z])", info):
                name = re.sub(r"\s*\(.*?\)\s*", " ", part).strip().rstrip(".")
                name = name[0].upper() + name[1:] if name else name
                if name:
                    terms[slug(name)] = {"name": name, "type": guess_type(name)}
        for rule in kp.rules:
            for p in rule.params:
                terms.setdefault(slug(p.name), {"name": p.name, "type": guess_type(p.name + " " + p.value)})
        return [
            Proposal(agent=self.name, subject=tid, payload={**t, "source_kps": [kp.kp_id]}, reason="Listed as business information needed, or used as a rule parameter.", confidence="high")
            for tid, t in terms.items()
        ]
