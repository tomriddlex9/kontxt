"""Internal matching baselines. The nine public adapters live in development.py."""
from . import intake, mapping  # noqa: F401  (registers agents)
from .base import REGISTRY, Agent  # noqa: F401
