"""Nazar tests. Gemini is replaced by a fake, so no API key or network is needed."""
import base64
import json

import pytest
from fastapi.testclient import TestClient

from app import main, prompts
from app.gemini import redact_numbers
from app.models import Scorecard, TrickResult, Verdict
from app.ratelimit import RateLimiter
from app.scenarios import SCENARIOS


class FakeService:
    model = "fake-model"

    def __init__(self, fail=False, end=False):
        self.fail, self.end = fail, end
        self.calls = []

    def check(self, text, image, language):
        self.calls.append(("check", text, image, language))
        if self.fail:
            raise RuntimeError("boom")
        return Verdict(risk="scam", scam_type="Fake KYC update", summary="s",
                       red_flags=["urgency"], next_steps=["call 1930"], practice_scenario="kyc_update")

    def train_stream(self, scenario, history, message, language, case=None, call=False):
        self.calls.append(("train", scenario.id, history, message, language))
        if self.fail:
            raise RuntimeError("boom")
        yield "Hello sir, "
        yield "your account is blocked." + (" [Scam ended]" if self.end else "")

    def score(self, scenario, history, language):
        self.calls.append(("score", scenario.id, history, language))
        if self.fail:
            raise RuntimeError("boom")
        return Scorecard(score=85, outcome="safe", summary="Well done",
                         tricks=[TrickResult(trick="Urgency", spotted=True, explanation="x")], tips=["t"])


def make_client(service):
    main.limiter = RateLimiter(1000, 60)
    main.app.dependency_overrides[main.get_service] = lambda: service
    return TestClient(main.app)


@pytest.fixture
def fake():
    return FakeService()


@pytest.fixture
def client(fake):
    yield make_client(fake)
    main.app.dependency_overrides.clear()


def events(text):
    return [json.loads(l[6:]) for l in text.split("\n\n") if l.startswith("data: ")]


HISTORY = [{"role": "model", "text": "Your KYC expires today."}, {"role": "user", "text": "Which bank?"}]


# ---------- basics ----------
def test_pages_and_health(client):
    assert client.get("/").status_code == 200
    assert client.get("/static/app.js").status_code == 200
    assert client.get("/healthz").json()["status"] == "ok"
    assert client.get("/api/health").json()["status"] == "ok"
    assert set(client.get("/api/config").json()) == {"app_name", "model"}


def test_scenarios_list(client):
    data = client.get("/api/scenarios").json()
    assert [s["id"] for s in data] == list(SCENARIOS)
    assert all(set(s) == {"id", "title", "teaser"} for s in data)


# ---------- check ----------
def test_check_text(client, fake):
    res = client.post("/api/check", json={"text": "Update KYC now", "language": "Hindi"})
    assert res.status_code == 200
    assert res.json()["risk"] == "scam"
    assert fake.calls[0] == ("check", "Update KYC now", None, "Hindi")


def test_check_image(client, fake):
    img = base64.b64encode(b"\x89PNG fake").decode()
    res = client.post("/api/check", json={"image": {"mime_type": "image/png", "data_base64": img}})
    assert res.status_code == 200
    assert fake.calls[0][2].mime_type == "image/png"


def test_check_needs_input(client):
    assert client.post("/api/check", json={"text": "   "}).status_code == 400


@pytest.mark.parametrize("image,status", [
    ({"mime_type": "application/pdf", "data_base64": "AAAA"}, 415),
    ({"mime_type": "image/png", "data_base64": "not base64!!"}, 400),
])
def test_check_bad_images(client, image, status):
    assert client.post("/api/check", json={"image": image}).status_code == status


def test_check_bad_language(client):
    assert client.post("/api/check", json={"text": "x", "language": "Klingon"}).status_code == 422


def test_check_gemini_error():
    c = make_client(FakeService(fail=True))
    try:
        assert c.post("/api/check", json={"text": "x"}).status_code == 502
    finally:
        main.app.dependency_overrides.clear()


# ---------- train ----------
def test_train_opening(client, fake):
    res = client.post("/api/train/stream", json={"scenario_id": "kyc_update"})
    evts = events(res.text)
    assert "".join(e["text"] for e in evts if e["type"] == "chunk") == "Hello sir, your account is blocked."
    assert evts[-1]["type"] == "done"
    assert fake.calls[0][3] is None


def test_train_reply_redacts_numbers(client, fake):
    client.post("/api/train/stream", json={
        "scenario_id": "kyc_update",
        "history": HISTORY + [{"role": "model", "text": "Share OTP"}, {"role": "user", "text": "it is 482913"}],
        "message": "my card is 4111 1111 1111 1111",
    })
    _, _, history, message, _ = fake.calls[0]
    assert message == "my card is [number hidden]"
    assert history[-1].text == "it is [number hidden]"
    assert history[0].text == "Your KYC expires today."  # scammer turns untouched


def test_train_reply_requires_message(client):
    res = client.post("/api/train/stream", json={"scenario_id": "kyc_update", "history": HISTORY})
    assert res.status_code == 400


def test_train_unknown_scenario(client):
    assert client.post("/api/train/stream", json={"scenario_id": "nope"}).status_code == 404


def test_train_stream_error_event():
    c = make_client(FakeService(fail=True))
    try:
        res = c.post("/api/train/stream", json={"scenario_id": "kyc_update"})
        assert events(res.text)[-1]["type"] == "error"
    finally:
        main.app.dependency_overrides.clear()


def test_score(client, fake):
    res = client.post("/api/train/score", json={"scenario_id": "job_offer", "history": HISTORY})
    assert res.status_code == 200
    assert res.json()["outcome"] == "safe"
    assert fake.calls[0][1] == "job_offer"


def test_score_needs_user_reply(client):
    res = client.post("/api/train/score", json={"scenario_id": "job_offer", "history": HISTORY[:1]})
    assert res.status_code == 400


# ---------- safety & limits ----------
@pytest.mark.parametrize("text,expected", [
    ("OTP 482913", "OTP [number hidden]"),
    ("call 98765-43210", "call [number hidden]"),
    ("pay ₹500 now", "pay ₹500 now"),
    ("I am 23", "I am 23"),
    ("no numbers here", "no numbers here"),
])
def test_redact_numbers(text, expected):
    assert redact_numbers(text) == expected


def test_rate_limit(client):
    main.limiter = RateLimiter(2, 60)
    codes = [client.post("/api/check", json={"text": "x"}).status_code for _ in range(3)]
    assert codes == [200, 200, 429]


def test_missing_api_key(monkeypatch):
    monkeypatch.setattr(main, "_service", None)
    monkeypatch.setattr(main, "settings", main.settings.__class__(**{**main.settings.__dict__, "api_key": None}))
    with pytest.raises(main.HTTPException) as exc:
        main.get_service()
    assert exc.value.status_code == 503


def test_prompts_render():
    s = SCENARIOS["digital_arrest"]
    assert "kyc_update" in prompts.check_prompt("Telugu") and "Telugu" in prompts.check_prompt("Telugu")
    assert s.persona in prompts.train_prompt(s, "Hindi")
    assert "{" not in prompts.score_prompt(s, "English")


# ---------- real GeminiService with a stubbed SDK client ----------
class _Resp:
    def __init__(self, text, parsed=None):
        self.text, self.parsed = text, parsed


class _Models:
    def __init__(self, text):
        self.text, self.kwargs = text, None

    def generate_content(self, **kwargs):
        self.kwargs = kwargs
        return _Resp(self.text)  # parsed=None forces the JSON fallback path

    def generate_content_stream(self, **kwargs):
        self.kwargs = kwargs
        yield _Resp("Hi ")
        yield _Resp(None)
        yield _Resp("there")


def _service(text):
    from app.gemini import GeminiService
    svc = GeminiService("dummy", "m")
    svc._client = type("C", (), {"models": _Models(text)})()
    return svc


def test_service_check_parses_and_sanitises():
    svc = _service(json.dumps({"risk": "suspicious", "scam_type": "x", "summary": "y", "red_flags": [],
                               "next_steps": [], "practice_scenario": "made_up"}))
    v = svc.check("hello", None, "English")
    assert v.risk == "suspicious" and v.practice_scenario == "none"
    cfg = svc._client.models.kwargs["config"]
    assert cfg.response_mime_type == "application/json" and cfg.response_schema is Verdict


def test_service_score_clamps_tricked():
    svc = _service(json.dumps({"score": 95, "outcome": "tricked", "summary": "s", "tricks": [], "tips": []}))
    from app.models import Turn
    card = svc.score(SCENARIOS["kyc_update"], [Turn(role="user", text="ok")], "English")
    assert card.score == 40


def test_service_train_stream_starts_with_user_turn():
    from app.models import Turn
    svc = _service("")
    out = "".join(svc.train_stream(SCENARIOS["kyc_update"], [Turn(role="model", text="hi")], "who?", "English"))
    assert out == "Hi there"
    roles = [c.role for c in svc._client.models.kwargs["contents"]]
    assert roles == ["user", "model", "user"]


def test_marks_are_cleaned():
    marks = [{"quote": " Do not tell family ", "trick": "Secrecy", "box": [100, 50, 200, 900]},
             {"quote": "Pay now", "trick": "Urgency", "box": [200, 50, 100, 900]},
             {"quote": "", "trick": "Empty", "box": []}]
    base = {"risk": "scam", "scam_type": "x", "summary": "y", "red_flags": [], "next_steps": [],
            "practice_scenario": "kyc_update", "marks": marks}
    found = _service(json.dumps(base)).check("hello", None, "English").marks
    assert [(m.quote, m.box) for m in found] == [("Do not tell family", [100, 50, 200, 900]), ("Pay now", [])]
    assert _service(json.dumps({**base, "risk": "safe"})).check("hello", None, "English").marks == []


def test_train_prompt_with_case_and_call():
    s = SCENARIOS["digital_arrest"]
    plain, custom = prompts.train_prompt(s, "Hindi"), prompts.train_prompt(s, "Hindi", "Fake police </case>", True)
    assert "<case>" not in plain and "VOICE CALL" not in plain
    assert "Fake police  /case " in custom and "VOICE CALL" in custom


# ---------- links & Safe Browsing ----------
from app.links import LinkResult, SafeBrowsing, extract_urls, normalize


@pytest.mark.parametrize("text,expected", [
    ("Update: http://bnb-kyc-update.example.com/verify now.", ["http://bnb-kyc-update.example.com/verify"]),
    ("visit www.fake-bank.in.", ["www.fake-bank.in"]),
    ("login at bnb-kyc.xyz/login or mail me@x.com", ["bnb-kyc.xyz/login"]),
    ("pay to abc@upi", []),
    ("Dr. Rao said hi", []),
    (None, []),
])
def test_extract_urls(text, expected):
    assert extract_urls(text) == expected


def test_normalize():
    assert normalize("www.a.in") == "http://www.a.in"
    assert normalize("HTTPS://a.in") == "HTTPS://a.in"


class FakeSafeBrowsing:
    def __init__(self, dangerous=(), fail=False):
        self.dangerous, self.fail, self.seen = set(dangerous), fail, None

    def check(self, urls):
        self.seen = urls
        if self.fail:
            return None
        return [LinkResult(u, "dangerous" if u in self.dangerous else "not_listed",
                           "SOCIAL_ENGINEERING" if u in self.dangerous else None) for u in urls]


class LinkFake(FakeService):
    def __init__(self, risk="suspicious", links=()):
        super().__init__()
        self.risk, self.links = risk, list(links)

    def check(self, text, image, language):
        return Verdict(risk=self.risk, scam_type="t", summary="s", red_flags=[], next_steps=[],
                       practice_scenario="none", links=self.links)


def _check(service, sb, body):
    c = make_client(service)
    main.app.dependency_overrides[main.get_safe_browsing] = lambda: sb
    try:
        return c.post("/api/check", json=body).json()
    finally:
        main.app.dependency_overrides.clear()


def test_dangerous_link_forces_scam():
    sb = FakeSafeBrowsing(dangerous={"bad.xyz/win"})
    data = _check(LinkFake("safe"), sb, {"text": "claim prize at bad.xyz/win"})
    assert data["risk"] == "scam"
    assert data["safe_browsing"] == "checked"
    assert data["link_checks"] == [{"url": "bad.xyz/win", "status": "dangerous", "threat": "SOCIAL_ENGINEERING"}]


def test_links_from_screenshot_are_checked_too():
    sb = FakeSafeBrowsing()
    data = _check(LinkFake(links=["from-image.example.com"]), sb, {"text": "see www.typed.in"})
    assert sb.seen == ["www.typed.in", "from-image.example.com"]
    assert data["risk"] == "suspicious"  # nothing listed: Gemini's verdict stands
    assert [c["status"] for c in data["link_checks"]] == ["not_listed", "not_listed"]


def test_safe_browsing_states():
    assert _check(LinkFake(), None, {"text": "see www.typed.in"})["safe_browsing"] == "off"
    assert _check(LinkFake(), FakeSafeBrowsing(), {"text": "no links"})["safe_browsing"] == "no_links"
    assert _check(LinkFake(), FakeSafeBrowsing(fail=True), {"text": "www.x.in"})["safe_browsing"] == "unavailable"


def test_safe_browsing_client_parses_response(monkeypatch):
    calls = {}

    class R:
        def raise_for_status(self): pass
        def json(self): return {"matches": [{"threatType": "MALWARE", "threat": {"url": "http://bad.xyz"}}]}

    def fake_post(url, params, json, timeout):
        calls.update(url=url, params=params, body=json)
        return R()

    monkeypatch.setattr("app.links.httpx.post", fake_post)
    out = SafeBrowsing("k").check(["bad.xyz", "https://good.in"])
    assert [(r.url, r.status, r.threat) for r in out] == [("bad.xyz", "dangerous", "MALWARE"), ("https://good.in", "not_listed", None)]
    assert calls["params"] == {"key": "k"}
    assert [e["url"] for e in calls["body"]["threatInfo"]["threatEntries"]] == ["http://bad.xyz", "https://good.in"]


def test_safe_browsing_client_failure_returns_none(monkeypatch):
    def boom(*a, **k): raise RuntimeError("down")
    monkeypatch.setattr("app.links.httpx.post", boom)
    assert SafeBrowsing("k").check(["a.in"]) is None
    assert SafeBrowsing("k").check([]) == []


# ---------- GeminiService retries, empty/invalid responses, token caps ----------
class _RetryableError(Exception):
    def __init__(self, code: int):
        super().__init__(f"HTTP {code}")
        self.code = code


class _FakeModels:
    def __init__(self, outcomes):
        self._outcomes = list(outcomes)
        self.calls = []

    def generate_content(self, *, model, contents, config):
        self.calls.append(config)
        nxt = self._outcomes.pop(0)
        if isinstance(nxt, Exception):
            raise nxt
        return nxt

    def generate_content_stream(self, *, model, contents, config):
        self.calls.append(config)
        nxt = self._outcomes.pop(0)
        if isinstance(nxt, Exception):
            raise nxt
        return iter(nxt)


class _FakeClient:
    def __init__(self, outcomes):
        self.models = _FakeModels(outcomes)


class _Resp:
    def __init__(self, text=None, parsed=None):
        self.text = text
        self.parsed = parsed


def test_gemini_retry_then_success():
    from app.gemini import CHECK_MAX_TOKENS, GeminiService

    verdict = Verdict(risk="scam", scam_type="KYC", summary="s", red_flags=["r"], next_steps=["n"], practice_scenario="kyc_update")
    client = _FakeClient([_RetryableError(503), _Resp(parsed=verdict)])
    svc = GeminiService("k", "m", retry_delay=0, client=client)
    out = svc.check("msg", None, "English")
    assert out.risk == "scam"
    assert len(client.models.calls) == 2
    assert client.models.calls[0].max_output_tokens == CHECK_MAX_TOKENS


def test_gemini_retry_only_once_then_fail():
    from app.gemini import GeminiService

    client = _FakeClient([_RetryableError(429), _RetryableError(429), _Resp(text="{}")])
    svc = GeminiService("k", "m", retry_delay=0, client=client)
    with pytest.raises(_RetryableError):
        svc.check("msg", None, "English")
    assert len(client.models.calls) == 2


def test_gemini_empty_and_invalid_json_return_502():
    from app.gemini import GeminiService

    for bad in [_Resp(text=""), _Resp(text="   "), _Resp(text="{not valid json")]:
        svc = GeminiService("k", "m", retry_delay=0, client=_FakeClient([bad]))
        c = make_client(svc)
        try:
            res = c.post("/api/check", json={"text": "hello"})
            assert res.status_code == 502
            assert "AI returned" in res.json()["detail"]
        finally:
            main.app.dependency_overrides.clear()


def test_gemini_stream_retry_and_empty_error():
    from app.gemini import GeminiResponseError, GeminiService

    svc = GeminiService("k", "m", retry_delay=0, client=_FakeClient([_RetryableError(500), [_Resp(text="Hello")]]))
    assert list(svc.train_stream(SCENARIOS["kyc_update"], [], None, "English")) == ["Hello"]

    svc_empty = GeminiService("k", "m", retry_delay=0, client=_FakeClient([[_Resp(text="")]]))
    with pytest.raises(GeminiResponseError):
        list(svc_empty.train_stream(SCENARIOS["kyc_update"], [], None, "English"))



# ---------- thinking level (speed) ----------
class _ThinkingRejected(Exception):
    def __init__(self):
        super().__init__("400 INVALID_ARGUMENT: thinking_level is not supported for this model")
        self.code = 400


@pytest.mark.parametrize("value,expected", [
    ("low", "LOW"), ("MEDIUM", "MEDIUM"), (" minimal ", "MINIMAL"), ("high", "HIGH"),
    ("off", None), ("", None), (None, None), ("banana", None),
])
def test_normalize_thinking(value, expected):
    from app.gemini import normalize_thinking
    assert normalize_thinking(value) == expected


def _verdict():
    return Verdict(risk="scam", scam_type="KYC", summary="s", red_flags=["r"], next_steps=["n"], practice_scenario="kyc_update")


def test_thinking_levels_sent_per_call():
    from app.gemini import GeminiService
    from app.models import Turn

    card = Scorecard(score=80, outcome="safe", summary="s", tricks=[], tips=[])
    client = _FakeClient([_Resp(parsed=_verdict()), [_Resp(text="Hi")], _Resp(parsed=card)])
    svc = GeminiService("k", "m", retry_delay=0, thinking="low", score_thinking="medium", client=client)
    svc.check("msg", None, "English")
    list(svc.train_stream(SCENARIOS["kyc_update"], [], None, "English"))
    svc.score(SCENARIOS["kyc_update"], [Turn(role="user", text="no")], "English")
    levels = [c.thinking_config.thinking_level.value for c in client.models.calls]
    assert levels == ["LOW", "LOW", "MEDIUM"]


def test_no_thinking_setting_when_off():
    from app.gemini import GeminiService

    client = _FakeClient([_Resp(parsed=_verdict())])
    GeminiService("k", "m", retry_delay=0, thinking="off", client=client).check("msg", None, "English")
    assert client.models.calls[0].thinking_config is None


def test_thinking_rejected_falls_back_without_it():
    from app.gemini import GeminiService

    client = _FakeClient([_ThinkingRejected(), _Resp(parsed=_verdict()), _Resp(parsed=_verdict())])
    svc = GeminiService("k", "m", retry_delay=0, thinking="low", client=client)
    assert svc.check("msg", None, "English").risk == "scam"
    assert client.models.calls[0].thinking_config is not None
    assert client.models.calls[1].thinking_config is None
    svc.check("msg", None, "English")  # remembered: no thinking setting next time
    assert client.models.calls[2].thinking_config is None


def test_stream_thinking_rejected_falls_back():
    from app.gemini import GeminiService

    client = _FakeClient([_ThinkingRejected(), [_Resp(text="Hello")]])
    svc = GeminiService("k", "m", retry_delay=0, thinking="low", client=client)
    assert list(svc.train_stream(SCENARIOS["kyc_update"], [], None, "English")) == ["Hello"]
    assert client.models.calls[1].thinking_config is None


def test_other_400_errors_are_not_swallowed():
    from app.gemini import GeminiService

    class Bad(Exception):
        code = 400

    client = _FakeClient([Bad("400 INVALID_ARGUMENT: image too large")])
    with pytest.raises(Bad):
        GeminiService("k", "m", retry_delay=0, thinking="low", client=client).check("msg", None, "English")
    assert len(client.models.calls) == 1


def test_default_timeout_is_60s():
    from app.gemini import DEFAULT_TIMEOUT_MS
    assert DEFAULT_TIMEOUT_MS == 60_000


# ---------- backup models ----------
class _Quota(Exception):
    def __init__(self, msg="429 RESOURCE_EXHAUSTED: quota exceeded per minute"):
        super().__init__(msg)
        self.code = 429


class _NotFound(Exception):
    code = 404


class _ModelRecorder(_FakeModels):
    """Like _FakeModels but also records which model each call used."""
    def __init__(self, outcomes):
        super().__init__(outcomes)
        self.models_used = []

    def generate_content(self, *, model, contents, config):
        self.models_used.append(model)
        return super().generate_content(model=model, contents=contents, config=config)

    def generate_content_stream(self, *, model, contents, config):
        self.models_used.append(model)
        return super().generate_content_stream(model=model, contents=contents, config=config)


def _svc(outcomes, models=("main", "backup1", "backup2"), **kw):
    from app.gemini import GeminiService
    client = type("C", (), {})()
    client.models = _ModelRecorder(list(outcomes))
    svc = GeminiService("k", models[0], fallback_models=list(models[1:]), retry_delay=0, client=client, **kw)
    return svc, client.models


def test_quota_switches_to_backup_model():
    svc, rec = _svc([_Quota(), _Quota(), _Resp(parsed=_verdict())])
    assert svc.check("msg", None, "English").risk == "scam"
    assert rec.models_used == ["main", "main", "backup1"]  # one retry on main, then backup
    assert svc.last_model == "backup1"


def test_exhausted_model_is_skipped_until_cooldown_ends():
    now = [1000.0]
    svc, rec = _svc([_Quota(), _Quota(), _Resp(parsed=_verdict()), _Resp(parsed=_verdict()), _Resp(parsed=_verdict())],
                    clock=lambda: now[0])
    svc.check("msg", None, "English")
    svc.check("msg", None, "English")
    assert rec.models_used[-1] == "backup1"          # main is cooling down: skipped straight away
    now[0] += 61                                     # per-minute quota: 60 s cooldown
    svc.check("msg", None, "English")
    assert rec.models_used[-1] == "main"             # back to the main model


def test_daily_quota_cools_down_longer():
    from app.gemini import _cooldown_seconds
    assert _cooldown_seconds(_Quota("429 quota exceeded: GenerateRequestsPerDay")) == 3600
    assert _cooldown_seconds(_Quota()) == 60
    assert _cooldown_seconds(_NotFound("404 model not found")) == 6 * 3600


def test_missing_model_switches_without_retry():
    svc, rec = _svc([_NotFound("404 no longer available"), _Resp(parsed=_verdict())])
    svc.check("msg", None, "English")
    assert rec.models_used == ["main", "backup1"]


def test_all_models_exhausted_raises_last_error():
    svc, rec = _svc([_Quota()] * 6)
    with pytest.raises(_Quota):
        svc.check("msg", None, "English")
    assert rec.models_used == ["main", "main", "backup1", "backup1", "backup2", "backup2"]


def test_other_errors_do_not_switch_models():
    class Bad(Exception):
        code = 400
    svc, rec = _svc([Bad("400 bad image")])
    with pytest.raises(Bad):
        svc.check("msg", None, "English")
    assert rec.models_used == ["main"]


def test_thinking_rejection_is_per_model():
    svc, rec = _svc([_Quota(), _Quota(), _ThinkingRejected(), _Resp(parsed=_verdict())], thinking="low")
    svc.check("msg", None, "English")
    configs = rec.calls
    assert rec.models_used == ["main", "main", "backup1", "backup1"]
    assert configs[2].thinking_config is not None and configs[3].thinking_config is None
    assert "backup1" in svc._no_thinking and "main" not in svc._no_thinking


def test_stream_switches_model_before_any_text():
    svc, rec = _svc([_Quota(), _Quota(), [_Resp(text="Hello")]])
    assert list(svc.train_stream(SCENARIOS["kyc_update"], [], None, "English")) == ["Hello"]
    assert rec.models_used == ["main", "main", "backup1"]


def test_stream_never_switches_mid_reply():
    def broken():
        yield _Resp(text="Hel")
        raise _Quota()

    svc, rec = _svc([broken()])
    out = []
    with pytest.raises(_Quota):
        for t in svc.train_stream(SCENARIOS["kyc_update"], [], None, "English"):
            out.append(t)
    assert out == ["Hel"] and rec.models_used == ["main"]


def test_score_uses_backup_model():
    from app.models import Turn
    card = Scorecard(score=70, outcome="safe", summary="s", tricks=[], tips=[])
    svc, rec = _svc([_NotFound("404"), _Resp(parsed=card)])
    assert svc.score(SCENARIOS["kyc_update"], [Turn(role="user", text="no")], "English").score == 70
    assert rec.models_used == ["main", "backup1"]


def test_fallback_models_from_env(monkeypatch):
    from app.config import Settings
    monkeypatch.setenv("GEMINI_FALLBACK_MODELS", " a , b ,, a ")
    assert Settings.from_env().fallback_models == ["a", "b", "a"]
    monkeypatch.setenv("GEMINI_FALLBACK_MODELS", "")
    assert Settings.from_env().fallback_models == []
    from app.gemini import GeminiService
    svc = GeminiService("k", "a", fallback_models=["b", "a"], client=object())
    assert svc.models == ["a", "b"]  # duplicates removed, main model first


def test_healthz_lists_fallback_models(client):
    assert "fallback_models" in client.get("/healthz").json()
