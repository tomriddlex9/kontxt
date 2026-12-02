"""Internal baseline matching DTOs. Public boundaries validate generated contracts."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

FieldType = Literal["date", "enum", "number", "text", "bool", "id"]


class KpParam(BaseModel):
    name: str
    value: str


class KpRule(BaseModel):
    id: str
    n: int
    when: str
    then: str
    params: list[KpParam] = []
    page: int | None = None


class KpVersion(BaseModel):
    """Payload of a kp.version.published egress event."""
    kp_id: str
    version: str
    name: str
    domain: str
    owner: str
    rules: list[KpRule] = []
    thresholds: list[str] = []
    business_info: list[str] = Field(default_factory=list, alias="businessInfo")

    model_config = ConfigDict(populate_by_name=True)


class EgressEvent(BaseModel):
    id: str
    type: Literal["kp.version.published", "kp.version.retired", "kp.review_by.changed", "handoff.created"]
    source: str = "helio-kp"
    time: str
    data: KpVersion


class CatalogField(BaseModel):
    id: str
    name: str
    type: FieldType
    description: str = ""
    samples: list[str] = []


class GlossaryTerm(BaseModel):
    id: str
    name: str
    type: FieldType
    source_kps: list[str] = []


class Target(BaseModel):
    kind: Literal["field", "derived", "question", "none"]
    field_id: str | None = None
    expr: str | None = None


class Proposal(BaseModel):
    """Every agent output is a proposal: a person accepts it, nothing auto-publishes."""
    agent: str
    subject: str
    payload: dict[str, Any]
    reason: str
    confidence: Literal["high", "medium", "low"]


class AgentRun(BaseModel):
    id: str
    agent: str
    context_id: str
    step: str
    status: Literal["running", "done", "failed"]
    proposals: list[Proposal] = []
    ms: int = 0
