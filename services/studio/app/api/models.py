"""Strict HTTP request models; domain documents use canonical generated schemas."""

from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class LoginBody(StrictModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=256)


class PasswordBody(StrictModel):
    currentPassword: str = Field(min_length=1, max_length=256)
    newPassword: str = Field(min_length=12, max_length=256)


class StepBody(StrictModel):
    patch: dict[str, Any]
    revision: int | None = Field(default=None, ge=1)


class CreateBody(StrictModel):
    name: str = Field(min_length=1, max_length=160)
    question: str = Field(min_length=3, max_length=2000)
    domain: str = "HR"
    source: str = "question"
    kpIds: list[str] = Field(default_factory=list, max_length=20)
    templateId: str | None = None


class FeedbackBody(StrictModel):
    reason: str = Field(min_length=1, max_length=2000)


class CreateUserBody(StrictModel):
    email: str = Field(min_length=3, max_length=320)
    name: str = Field(min_length=1, max_length=160)
    password: str = Field(min_length=12, max_length=256)
    roles: list[str] = Field(default_factory=lambda: ["asker"], min_length=1, max_length=10)
    domains: list[str] = Field(default_factory=list, max_length=20)
    employeeId: str | None = Field(default=None, max_length=100)


class UpdateUserBody(StrictModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    roles: list[str] | None = Field(default=None, min_length=1, max_length=10)
    domains: list[str] | None = Field(default=None, max_length=20)
    active: bool | None = None


class ResetPasswordBody(StrictModel):
    password: str = Field(min_length=12, max_length=256)


class SettingsBody(StrictModel):
    reviewDays: int | None = Field(default=None, ge=1, le=3650)
    maxChainDepth: int | None = Field(default=None, ge=0, le=2)
    autoAcceptRegistryMappings: bool | None = None
    agentsEnabled: bool | None = None
    egressEnabled: bool | None = None
