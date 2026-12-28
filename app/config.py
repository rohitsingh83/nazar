"""App settings, read from environment variables (set them on Cloud Run)."""
import os
from dataclasses import dataclass


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    app_name: str
    api_key: str | None
    safe_browsing_api_key: str | None
    model: str
    fallback_models: list[str]
    thinking: str
    score_thinking: str
    rate_limit_requests: int
    rate_limit_window_seconds: int
    max_image_bytes: int

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            app_name=os.environ.get("APP_NAME", "Nazar"),
            api_key=os.environ.get("GEMINI_API_KEY") or None,
            safe_browsing_api_key=os.environ.get("SAFE_BROWSING_API_KEY") or None,
            model=os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite"),
            fallback_models=[
                m.strip()
                for m in os.environ.get("GEMINI_FALLBACK_MODELS", "gemini-3.1-flash-lite,gemini-3.5-flash,gemini-4-hydrogen").split(",")
                if m.strip()
            ],
            thinking=os.environ.get("GEMINI_THINKING", "minimal"),
            score_thinking=os.environ.get("GEMINI_THINKING_SCORE", "low"),
            rate_limit_requests=_int("RATE_LIMIT_REQUESTS", 30),
            rate_limit_window_seconds=_int("RATE_LIMIT_WINDOW_SECONDS", 60),
            max_image_bytes=_int("MAX_IMAGE_BYTES", 5 * 1024 * 1024),
        )
