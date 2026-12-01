"""Internal deterministic matching primitives; public adapters live in development.py.

These objects have no persistence, network or approval capabilities. The
application validates their proposals before applying any human decision.
"""
from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, ClassVar

from app.models import Proposal

REGISTRY: dict[str, Agent] = {}


class Agent(ABC):
    name: ClassVar[str]
    step: ClassVar[str]

    def __init_subclass__(cls, **kw: Any) -> None:
        super().__init_subclass__(**kw)
        if getattr(cls, "name", None):
            REGISTRY[cls.name] = cls()

    @abstractmethod
    def run(self, context: dict[str, Any]) -> list[Proposal]:
        ...
