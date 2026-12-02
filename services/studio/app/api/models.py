"""Strict HTTP request models; domain documents use canonical generated schemas."""

from typing import Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator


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


class CloneBody(StrictModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    question: str | None = Field(default=None, min_length=3, max_length=2000)
    version: str | None = Field(default=None, min_length=1, max_length=100)

    @field_validator("name", "question", mode="before")
    @classmethod
    def non_null_text(cls: type[Self], value: object) -> object:
        if value is None:
            raise ValueError("Provided clone text cannot be null")
        return value


class ApprovalBody(StrictModel):
    result: Literal["approved", "changes_requested"]
    comment: str = Field(default="", max_length=2000)


class AccessDecisionBody(FeedbackBody):
    env: Literal["test", "live"]
    result: Literal["granted", "declined"]


class UpgradeBody(FeedbackBody):
    kpId: str = Field(min_length=1, max_length=100)
    version: str = Field(min_length=1, max_length=100)
    revision: int | None = Field(default=None, ge=1)


class AssignExceptionBody(FeedbackBody):
    ownerId: str = Field(min_length=1, max_length=100)


class ResolveExceptionBody(FeedbackBody):
    runId: str = Field(min_length=1, max_length=100)


class BindingsBody(StrictModel):
    bindings: list[dict[str, Any]] = Field(default_factory=list)
    revision: int | None = Field(default=None, ge=1)


class RunCallbackBody(StrictModel):
    package: dict[str, Any]
    callerId: str = Field(min_length=1, max_length=100)
    employeeId: str = Field(min_length=1, max_length=100)
    mode: Literal["live", "test"] = "live"
    question: str = Field(default="", max_length=2000)
    latencyMs: float = Field(default=0, ge=0, allow_inf_nan=False)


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
