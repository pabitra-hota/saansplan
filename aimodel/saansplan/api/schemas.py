"""Pydantic request/response models."""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field


class ErrorResponse(BaseModel):
    error: str
    detail: str


class HealthResponse(BaseModel):
    status: str
    model_version: str
    gemini: dict
    data_end_date: Optional[str]
    modes_available: list[str]
    live_unavailable_reason: Optional[str] = None
    models_loaded: list[str]


class AlertCheckRequest(BaseModel):
    metric: Literal["aqi", "pm25"]
    threshold: float = Field(..., description="AQI 101-500, or PM2.5 in µg/m³ (kept separate)")
    issue_date: Optional[str] = Field(None, description="YYYY-MM-DD replay issue date; omit for live/default")


class BriefingRequest(BaseModel):
    style: Literal["citizen", "authority"] = "citizen"
    language: Literal["en", "hi"] = "en"
    issue_date: Optional[str] = None


class PolicyRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=500)
    language: Literal["en", "hi"] = "en"


class RoutineItem(BaseModel):
    label: str = Field(..., max_length=80)
    time: str = Field(..., description="HH:MM (24h) or e.g. 7am")


class AdvisorRequest(BaseModel):
    persona: str = Field("citizen", description="citizen | student | elderly | athlete | outdoor_worker | construction_business | authority")
    language: Literal["en", "hi"] = "en"
    routine: list[RoutineItem] = Field(default_factory=list, max_length=12)
    issue_date: Optional[str] = None


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"] = "user"
    content: str = Field(..., max_length=2000)


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=1000)
    language: Literal["en", "hi"] = "en"
    history: list[ChatTurn] = Field(default_factory=list, max_length=20)
    issue_date: Optional[str] = None
