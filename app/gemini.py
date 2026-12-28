"""All Gemini calls live here."""
import logging
import re
import time
from collections.abc import Iterator
from dataclasses import dataclass

from google import genai
from google.genai import errors, types
from pydantic import ValidationError

from app import prompts
from app.models import Mark, Scorecard, Turn, Verdict
from app.scenarios import SCENARIOS, Scenario

log = logging.getLogger("nazar.gemini")

_DIGITS = re.compile(r"\d(?:[\d\s-]{2,}\d)")  # 4+ digits, allowing spaces or dashes
_RETRYABLE_CODES = {429, 500, 503, 504}

CHECK_MAX_TOKENS = 2048
TRAIN_MAX_TOKENS = 1024
SCORE_MAX_TOKENS = 2048
DEFAULT_TIMEOUT_MS = 60_000
DEFAULT_RETRY_DELAY = 0.8


class GeminiResponseError(RuntimeError):
    """Raised when Gemini returns an empty, blocked, or invalid response."""


THINKING_LEVELS = {"minimal", "low", "medium", "high"}


def normalize_thinking(value: str | None) -> str | None:
    """'low' -> 'LOW'; 'off', '' or anything unknown -> None (send no thinking setting)."""
    value = (value or "").strip().lower()
    return value.upper() if value in THINKING_LEVELS else None


def _is_unavailable(exc: Exception) -> bool:
    """Quota used up (429) or model not available to this key (404): try the next model."""
    return getattr(exc, "code", None) in (404, 429)


def _cooldown_seconds(exc: Exception) -> float:
    """How long to skip a model after it failed: longer for a daily quota or a missing model."""
    if getattr(exc, "code", None) == 404:
        return 6 * 3600
    text = str(exc).lower()
    if "per day" in text or "perday" in text or "daily" in text:
        return 3600
    return 8 if getattr(exc, "code", None) in (500, 503) else 60  # an overload is usually over in seconds


def _is_thinking_rejected(exc: Exception) -> bool:
    """True when the API refused the request because of the thinking setting."""
    code = getattr(exc, "code", None)
    return code == 400 and "thinking" in str(exc).lower()


def redact_numbers(text: str) -> str:
    """Hide digit runs (OTPs, PINs, card and phone numbers) before they leave the server."""
    return _DIGITS.sub(
        lambda m: "[number hidden]" if sum(c.isdigit() for c in m.group()) >= 4 else m.group(),
        text,
    )


def clean_marks(verdict: Verdict) -> list[Mark]:
    """Keep at most 5 usable marks, and drop boxes that aren't valid 0-1000 rectangles."""
    if verdict.risk == "safe":
        return []
    marks = []
    for mark in verdict.marks:
        quote, trick = mark.quote.strip(), mark.trick.strip()
        if not quote or not trick or len(quote) > 300:
            continue
        b = mark.box
        valid = len(b) == 4 and all(0 <= n <= 1000 for n in b) and b[0] < b[2] and b[1] < b[3]
        marks.append(Mark(quote=quote, trick=trick, box=b if valid else []))
    return marks[:5]


@dataclass
class ImageInput:
    mime_type: str
    data: bytes


def _turns(history: list[Turn]) -> list[types.Content]:
    return [types.Content(role=t.role, parts=[types.Part(text=t.text)]) for t in history]


def _is_retryable(exc: Exception) -> bool:
    code = getattr(exc, "code", None)
    if code in _RETRYABLE_CODES:
        return True
    return isinstance(exc, errors.APIError) and exc.code in _RETRYABLE_CODES


def _parse_json_model(response, model_cls):
    parsed = getattr(response, "parsed", None)
    if isinstance(parsed, model_cls):
        return parsed
    text = (getattr(response, "text", None) or "").strip()
    if not text:
        raise GeminiResponseError("AI returned an empty or blocked response. Please try again.")
    try:
        return model_cls.model_validate_json(text)
    except (ValidationError, ValueError) as exc:
        raise GeminiResponseError("AI returned an unreadable response. Please try again.") from exc


class GeminiService:
    """Calls Gemini with a main model and optional backup models.

    If a model's free quota runs out (429) or it isn't available to the key (404),
    the call moves on to the next model, and the failed model is skipped for a while.
    """

    def __init__(
        self,
        api_key: str,
        model: str,
        *,
        fallback_models: list[str] | None = None,
        timeout_ms: int = DEFAULT_TIMEOUT_MS,
        retry_delay: float = DEFAULT_RETRY_DELAY,
        thinking: str | None = None,
        score_thinking: str | None = None,
        client=None,
        clock=time.monotonic,
    ):
        self.model = model
        self.models = list(dict.fromkeys([model, *(fallback_models or [])]))
        self._retry_delay = retry_delay
        self._clock = clock
        self._skip_until: dict[str, float] = {}
        # Thinking models (e.g. gemini-4-hydrogen) are slow if they think a lot.
        # Lower thinking for Check and the scammer chat keeps them fast; scoring thinks a bit more.
        self._thinking = normalize_thinking(thinking)
        self._score_thinking = normalize_thinking(score_thinking)
        self._no_thinking: set[str] = set()  # models that rejected the thinking setting
        self.last_model: str | None = None
        self._client = client or genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(timeout=timeout_ms),
        )

    # ---------- model selection ----------
    def _models_to_try(self) -> list[str]:
        now = self._clock()
        ready = [m for m in self.models if self._skip_until.get(m, 0) <= now]
        return ready or list(self.models)  # all cooling down: try them anyway, main model first

    def _mark_unavailable(self, model: str, exc: Exception) -> None:
        self._skip_until[model] = self._clock() + _cooldown_seconds(exc)
        log.warning("model %s unavailable (%s); trying the next model", model, getattr(exc, "code", "?"))

    def _thinking_config(self, model: str, level: str | None):
        if level is None or model in self._no_thinking:
            return None
        return types.ThinkingConfig(thinking_level=level)

    def _call_with_retry(self, fn):
        try:
            return fn()
        except Exception as exc:
            if not _is_retryable(exc):
                raise
            time.sleep(self._retry_delay)
            return fn()

    def _generate(self, make_config, contents):
        """generate_content across models: one retry per model, then the next model."""
        last_exc = None
        for model in self._models_to_try():
            def call(m=model):
                return self._client.models.generate_content(model=m, contents=contents, config=make_config(m))
            try:
                try:
                    response = self._call_with_retry(call)
                except Exception as exc:
                    if model in self._no_thinking or not _is_thinking_rejected(exc):
                        raise
                    self._no_thinking.add(model)  # try this model again without the thinking setting
                    response = self._call_with_retry(call)
                self.last_model = model
                return response
            except Exception as exc:
                if not (_is_unavailable(exc) or _is_retryable(exc)):
                    raise
                self._mark_unavailable(model, exc)
                last_exc = exc
        if last_exc is not None:
            raise last_exc
        raise GeminiResponseError("No Gemini models available.")

    # ---------- Check ----------
    def check(self, text: str | None, image: ImageInput | None, language: str) -> Verdict:
        parts = []
        if image is not None:
            parts.append(types.Part.from_bytes(data=image.data, mime_type=image.mime_type))
        parts.append(types.Part(text=f"Message to check:\n{text}" if text else "Check the message in this image."))

        response = self._generate(
            lambda m: types.GenerateContentConfig(
                system_instruction=prompts.check_prompt(language),
                response_mime_type="application/json",
                response_schema=Verdict,
                max_output_tokens=CHECK_MAX_TOKENS,
                thinking_config=self._thinking_config(m, self._thinking),
            ),
            [types.Content(role="user", parts=parts)],
        )
        verdict = _parse_json_model(response, Verdict)
        if verdict.practice_scenario not in SCENARIOS:
            verdict.practice_scenario = "none"
        verdict.marks = clean_marks(verdict)
        return verdict

    # ---------- Train ----------
    def train_stream(
        self, scenario: Scenario, history: list[Turn], message: str | None, language: str,
        case: str | None = None, call: bool = False,
    ) -> Iterator[str]:
        contents = [types.Content(role="user", parts=[types.Part(text=prompts.TRAIN_START)])]
        contents += _turns(history)
        if message:
            contents.append(types.Content(role="user", parts=[types.Part(text=message)]))

        def make_config(model):
            return types.GenerateContentConfig(
                system_instruction=prompts.train_prompt(scenario, language, case, call),
                max_output_tokens=TRAIN_MAX_TOKENS,
                thinking_config=self._thinking_config(model, self._thinking),
            )

        yielded = False
        last_exc = None
        for model in self._models_to_try():
            retried = False
            while True:
                try:
                    for chunk in self._client.models.generate_content_stream(
                        model=model, contents=contents, config=make_config(model)
                    ):
                        text = getattr(chunk, "text", None)
                        if text:
                            yielded = True
                            yield text
                    self.last_model = model
                    break
                except Exception as exc:
                    if yielded:
                        raise  # never switch models halfway through a reply
                    if model not in self._no_thinking and _is_thinking_rejected(exc):
                        self._no_thinking.add(model)
                        continue
                    if _is_retryable(exc) and not retried:
                        retried = True
                        time.sleep(self._retry_delay)
                        continue
                    if _is_unavailable(exc) or _is_retryable(exc):
                        self._mark_unavailable(model, exc)
                        last_exc = exc
                        break
                    raise
            if yielded:
                return
        if last_exc is not None:
            raise last_exc
        raise GeminiResponseError("AI returned an empty response. Please try again.")

    def score(self, scenario: Scenario, history: list[Turn], language: str) -> Scorecard:
        transcript = "\n".join(
            f"{'Scammer' if t.role == 'model' else 'User'}: {t.text}" for t in history
        )
        response = self._generate(
            lambda m: types.GenerateContentConfig(
                system_instruction=prompts.score_prompt(scenario, language),
                response_mime_type="application/json",
                response_schema=Scorecard,
                max_output_tokens=SCORE_MAX_TOKENS,
                thinking_config=self._thinking_config(m, self._score_thinking),
            ),
            f"Practice chat:\n{transcript}",
        )
        card = _parse_json_model(response, Scorecard)
        card.score = max(0, min(100, card.score))
        if card.outcome == "tricked":
            card.score = min(card.score, 40)
        return card
