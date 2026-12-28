"""Nazar API on Cloud Run.

Endpoints
  GET  /                    web UI
  GET  /api/health          health check (also /healthz)
  GET  /api/config          app name + model
  GET  /api/scenarios       training scenarios
  POST /api/check           screenshot and/or text -> verdict + Safe Browsing link checks
  POST /api/train/stream    scammer role-play, streamed as Server-Sent Events
  POST /api/train/score     practice chat -> scorecard
"""
import base64
import binascii
import json
import logging
import sys

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from app.config import Settings
from app.gemini import GeminiResponseError, GeminiService, ImageInput, redact_numbers
from app.links import MAX_LINKS, SafeBrowsing, extract_urls
from app.models import CheckRequest, CheckResponse, LinkCheck, ScoreRequest, Scorecard, TrainRequest, Turn
from app.ratelimit import RateLimiter
from app.scenarios import SCENARIOS, Scenario


class _JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        return json.dumps({"severity": record.levelname, "message": record.getMessage(), "logger": record.name})


_handler = logging.StreamHandler(sys.stdout)
_handler.setFormatter(_JsonFormatter())
logging.basicConfig(level=logging.INFO, handlers=[_handler], force=True)
log = logging.getLogger("nazar")

settings = Settings.from_env()
limiter = RateLimiter(settings.rate_limit_requests, settings.rate_limit_window_seconds)

app = FastAPI(title=settings.app_name)
app.mount("/static", StaticFiles(directory="static"), name="static")

ALLOWED_IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp", "image/heic", "image/heif"}
_service: GeminiService | None = None


def get_service() -> GeminiService:
    global _service
    if _service is None:
        if not settings.api_key:
            raise HTTPException(503, "GEMINI_API_KEY is not configured on the server.")
        _service = GeminiService(
            settings.api_key,
            settings.model,
            fallback_models=settings.fallback_models,
            thinking=settings.thinking,
            score_thinking=settings.score_thinking,
        )
    return _service


_safe_browsing: SafeBrowsing | None = None


def get_safe_browsing() -> SafeBrowsing | None:
    global _safe_browsing
    if settings.safe_browsing_api_key and _safe_browsing is None:
        _safe_browsing = SafeBrowsing(settings.safe_browsing_api_key)
    return _safe_browsing


def client_ip(request: Request) -> str:
    # Cloud Run appends the real client IP to X-Forwarded-For; the last entry can't be faked.
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[-1].strip()
    return request.client.host if request.client else "unknown"


def rate_limit(request: Request) -> None:
    if not limiter.allow(client_ip(request)):
        raise HTTPException(429, "Too many requests. Please wait a minute and try again.")


def get_scenario(scenario_id: str) -> Scenario:
    scenario = SCENARIOS.get(scenario_id)
    if scenario is None:
        raise HTTPException(404, f"Unknown scenario: {scenario_id}")
    return scenario


def parse_image(payload) -> ImageInput | None:
    if payload is None:
        return None
    if payload.mime_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(415, f"Unsupported image type: {payload.mime_type}")
    try:
        data = base64.b64decode(payload.data_base64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(400, "Image is not valid base64.")
    if len(data) > settings.max_image_bytes:
        raise HTTPException(413, "Image is too large (max 5 MB).")
    return ImageInput(payload.mime_type, data)


def redact_history(history: list[Turn]) -> list[Turn]:
    return [Turn(role=t.role, text=redact_numbers(t.text) if t.role == "user" else t.text) for t in history]


# ---------- routes ----------
@app.get("/", include_in_schema=False)
def index():
    return FileResponse("static/index.html")


@app.get("/api/health")
@app.get("/healthz", include_in_schema=False)  # Cloud Run can reserve paths ending in "z"
def healthz():
    return {
        "status": "ok",
        "model": settings.model,
        "fallback_models": settings.fallback_models,
        "api_key_configured": bool(settings.api_key),
        "safe_browsing_configured": bool(settings.safe_browsing_api_key),
    }


@app.get("/api/config")
def config():
    return {"app_name": settings.app_name, "model": settings.model}


@app.get("/api/scenarios")
def scenarios():
    return [{"id": s.id, "title": s.title, "teaser": s.teaser} for s in SCENARIOS.values()]


@app.post("/api/check", response_model=CheckResponse, dependencies=[Depends(rate_limit)])
def check(
    req: CheckRequest,
    service: GeminiService = Depends(get_service),
    safe_browsing: SafeBrowsing | None = Depends(get_safe_browsing),
):
    text = (req.text or "").strip() or None
    image = parse_image(req.image)
    if text is None and image is None:
        raise HTTPException(400, "Add a screenshot or paste the message to check.")
    try:
        verdict = service.check(text, image, req.language)
    except GeminiResponseError as exc:
        log.warning("check bad response: %s", exc)
        raise HTTPException(502, str(exc)) from exc
    except Exception as exc:
        log.exception("check failed")
        raise HTTPException(502, "AI service is temporarily unavailable. Please try again.") from exc

    # Links typed by the user plus links Gemini read from the screenshot
    urls = extract_urls(text)
    for link in verdict.links:
        if link not in urls and len(urls) < MAX_LINKS:
            urls.append(link)
    response = CheckResponse(**{**verdict.model_dump(), "links": urls})

    if safe_browsing is None:
        response.safe_browsing = "off"
    elif not urls:
        response.safe_browsing = "no_links"
    else:
        results = safe_browsing.check(urls)
        if results is None:
            response.safe_browsing = "unavailable"
        else:
            response.safe_browsing = "checked"
            response.link_checks = [LinkCheck(url=r.url, status=r.status, threat=r.threat) for r in results]
            if any(r.status == "dangerous" for r in results):
                response.risk = "scam"  # a known-dangerous link settles it
    return response


def _sse(payload: dict) -> str:
    return f"data: {json.dumps(payload)}\n\n"


@app.post("/api/train/stream", dependencies=[Depends(rate_limit)])
def train_stream(req: TrainRequest, service: GeminiService = Depends(get_service)):
    scenario = get_scenario(req.scenario_id)
    if req.history and not req.message:
        raise HTTPException(400, "Type a reply to continue the practice chat.")
    history = redact_history(req.history)
    message = redact_numbers(req.message) if req.message else None
    case = redact_numbers(req.case) if req.case else None

    def events():
        try:
            for text in service.train_stream(scenario, history, message, req.language, case, req.call):
                yield _sse({"type": "chunk", "text": text})
            yield _sse({"type": "done"})
        except GeminiResponseError as exc:
            log.warning("train stream bad response: %s", exc)
            yield _sse({"type": "error", "code": 502, "message": str(exc)})
        except Exception as exc:
            log.exception("train stream failed")
            yield _sse({"type": "error", "code": 502, "message": "AI service is temporarily unavailable. Please try again."})

    return StreamingResponse(
        events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    )


@app.post("/api/train/score", response_model=Scorecard, dependencies=[Depends(rate_limit)])
def train_score(req: ScoreRequest, service: GeminiService = Depends(get_service)):
    scenario = get_scenario(req.scenario_id)
    if not any(t.role == "user" for t in req.history):
        raise HTTPException(400, "Reply to the scammer at least once before scoring.")
    try:
        return service.score(scenario, redact_history(req.history), req.language)
    except GeminiResponseError as exc:
        log.warning("score bad response: %s", exc)
        raise HTTPException(502, str(exc)) from exc
    except Exception as exc:
        log.exception("score failed")
        raise HTTPException(502, "AI service is temporarily unavailable. Please try again.") from exc
