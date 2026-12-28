"""Request and response models shared by the API and the Gemini layer."""
from typing import Literal

from pydantic import BaseModel, Field

Language = Literal["English", "Hindi", "Telugu"]
RiskLevel = Literal["scam", "suspicious", "safe"]
Outcome = Literal["safe", "tricked", "unfinished"]


# ---------- Gemini structured outputs ----------
class Mark(BaseModel):
    """A piece of the message that gives the scam away."""
    quote: str = Field(description="Exact words from the message")
    trick: str = Field(description="Short label, e.g. 'False urgency'")
    box: list[int] = Field(default_factory=list, description="[ymin, xmin, ymax, xmax] from 0 to 1000 for a screenshot, else empty")


class Verdict(BaseModel):
    risk: RiskLevel
    scam_type: str = Field(description="Short label, e.g. 'Fake KYC update'")
    summary: str = Field(description="One or two sentences explaining the verdict")
    red_flags: list[str]
    next_steps: list[str]
    practice_scenario: str = Field(description="Closest training scenario id, or 'none'")
    links: list[str] = Field(default_factory=list, description="Every web address visible in the message, exactly as written")
    marks: list[Mark] = Field(default_factory=list, description="Pieces of the message that give the trick away")


class LinkCheck(BaseModel):
    url: str
    status: Literal["dangerous", "not_listed"]
    threat: str | None = None


class CheckResponse(Verdict):
    link_checks: list[LinkCheck] = Field(default_factory=list)
    safe_browsing: Literal["checked", "no_links", "unavailable", "off"] = "off"


class TrickResult(BaseModel):
    trick: str
    spotted: bool
    explanation: str


class Scorecard(BaseModel):
    score: int = Field(description="0 to 100")
    outcome: Outcome
    summary: str
    tricks: list[TrickResult]
    tips: list[str]


# ---------- API requests ----------
class ImagePayload(BaseModel):
    mime_type: str
    data_base64: str


class Turn(BaseModel):
    role: Literal["user", "model"]
    text: str = Field(..., max_length=4000)


class CheckRequest(BaseModel):
    text: str | None = Field(default=None, max_length=5000)
    image: ImagePayload | None = None
    language: Language = "English"


class TrainRequest(BaseModel):
    scenario_id: str
    history: list[Turn] = Field(default_factory=list, max_length=40)
    message: str | None = Field(default=None, max_length=1000)
    language: Language = "English"
    case: str | None = Field(default=None, max_length=800)  # the scam the user just checked
    call: bool = False  # practise as a voice call


class ScoreRequest(BaseModel):
    scenario_id: str
    history: list[Turn] = Field(..., min_length=1, max_length=40)
    language: Language = "English"
