# AGENTS.md — Nazar 🧿

Read this whole file before doing anything in this repository. It is the single source of
truth for what Nazar is, what is already done, and the rules you must follow.
The step-by-step work plan is in `docs/ANTIGRAVITY_PLAN.md`.

## 1. What Nazar is

Nazar ("watchful eye" in Hindi) is an anti-scam web app for India, built for
**Gemini 4 Sprints, Hyderabad (Mon 28 Dec 2026, Google Hyderabad, Kothaguda), Finance theme**, run by GDG Cloud Hyderabad
with Google DeepMind and Google Cloud. Owner: Rohit Singh (student, Hyderabad).

Two modes, linked together:

- **Check:** the user uploads a screenshot (SMS, WhatsApp, payment request) or pastes text,
  a link or a UPI ID. Gemini returns a structured verdict: `scam` / `suspicious` / `safe`,
  scam type, summary, red flags, next steps (always including the 1930 helpline and
  cybercrime.gov.in for scams), a matching practice scenario, and every link it can see.
  Links are also checked with Google Safe Browsing (optional key).
- **Practise:** the user chats with a Gemini-powered AI scammer in one of six Indian scam
  scenarios (digital arrest, KYC update, part-time job, courier parcel, UPI refund,
  stock tips group). The scammer ends the chat with `[Scam ended]`; Gemini then scores
  the user (0–100, tricks spotted or missed, tips).
- **The loop:** every scam verdict has "Now beat this scammer", which copies the checked scam into a practice chat or call.

Languages: English, Hindi, Telugu (full UI translation + Gemini output + read-aloud).

## 2. Event rules (hard requirements — never break these)

1. **Live, working software.** No static mock-ups, no fake or hard-coded AI answers in the running app.
2. **Real Gemini API calls** for every AI feature (via the `google-genai` SDK). No other AI provider.
3. **Deployed on Google Cloud Run** with a **public URL** that works until judging ends.
4. Submission: Cloud Run URL + public GitHub repo + architecture overview, by **29 Dec 2026, 11:59 PM IST**
   (build on site 28 Dec 11:00–17:30, then continue from home).
5. The owner pays for their own API usage: keep calls efficient, never loop calls, keep the rate limit.

## 3. Current state (updated 29 Dec 2026)

**Live app:** the Node.js server (`server.ts`, `server/`) + `static/`, edited and published in Google AI Studio.
AI Studio holds the newest code: after a change there, export it and copy `server/`, `static/` and `metadata.json` here.

- 29 Dec, built in AI Studio: shield logo, voice-note and call checking (`audio`, `transcript`), Gemini voice for
  practice calls (`/api/speak`), “Trap or Safe?” game, animations, two-column laptop layout.
- `app/` (Python) is the first version, kept for reference: same prompts, no audio and no Gemini voice.
- Models: `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`, `gemini-3.5-flash`, `gemini-4-helium`. Scoring starts with `gemini-4-helium`
  (measured 29 Dec: score 2–5 s, picture check 5 s, sometimes 503; `gemini-4-hydrogen` still times out). Voice: `gemini-3.8-flash-lite-tts`,
  then `gemini-3.8-flash-tts`, `gemini-3.1-flash-tts-preview`. The SDK's own retries are off: they waste about 7 s on a 429.
- Tests: 27 Node and 71 Python tests pass.
- Not tested: the 24-case accuracy check, a real phone, spoken replies, Hindi and Telugu wording by a native reader.

**The notes below are the history up to 27 Dec. Where they differ, the lines above are current.**

Done and tested **with a fake Gemini** (39 passing tests, browser click-through, deploy dry-run):

- Backend: FastAPI app, all endpoints, validation, per-IP rate limit, number redaction,
  Safe Browsing integration, JSON logging.
- Frontend: Check + Practise tabs, verdict card, link results, Listen (browser speech),
  WhatsApp share, scorecard, EN/HI/TE translation with bundled Noto fonts, image shrinking.
- `deploy.sh` (Cloud Run, Secret Manager), GitHub Actions CI, docs, demo samples.

Since then (plan phases 0, 1, 2A and 3 done):

- Idea shortlisted (email 25 Dec); RSVP due 26 Dec noon.
- Real Gemini works: on 26 Dec `scripts/smoke_test.py --delay 13` passed 100% (all endpoints, 4 samples,
  Hindi + Telugu) with **`gemini-3.5-flash` as main model and `gemini-4-hydrogen` as backup** (the defaults then; since 27 Dec the main model is `gemini-3.5-flash-lite`, because `gemini-3.5-flash` was overloaded).
  `gemini-4-argon` is no longer available to new users. Retries also cover 504.
- `tests/eval/cases.json` (24 cases) + `scripts/eval_check.py` exist; a 3-case run scored 3/3.
- Robustness: 60 s timeout, one retry on 429/500/503, friendly translated errors, token caps
  (thinking models need ≥2048 for JSON), `GeminiResponseError` → 502.
- Speed: thinking level is set per call (`GEMINI_THINKING`, default `low`; scoring `medium`),
  with automatic fallback if a model rejects it. Before this, a screenshot check took up to 32 s.
- Backup models: if the main model hits its quota (429) or isn't available (404), calls move on to
  `GEMINI_FALLBACK_MODELS` (default `gemini-3.5-flash,gemini-4-hydrogen`), never switching mid-reply.
  This stretches the free tier; it is not a substitute for billing on judging day.
- 69 tests pass.

**NOT yet done / never verified:**

- Free tier is 5 requests/min and 20/day per model: billing is still strongly advised before judging.
  A Cloud Billing account is REQUIRED anyway to deploy on Cloud Run.
- `gemini-3.7-flash` timed out on images once, so it was removed from the backups.
- The project folder's parent has a stray empty git repo (`Gemini 4 Sprints - Nazar/.git`). Never commit or push
  from there: it would include `Application/` (personal details) and `Backups/`. Run git only inside `nazar/`.
- Full 24-case eval and prompt tuning (plan 2B), Practise-mode testing (2C) with real Gemini.
- Real timings after the thinking-level change (target: every check under 15 s).
- Safe Browsing with a real key.

- **LIVE (27 Dec):** https://nazar-scam-check-204971964417.asia-east1.run.app, published from Google AI Studio
  (Starter Tier, no billing account), running the Node.js server. To update it: change the code in AI Studio, then Republish.
- **Model timing (27 Dec, one screenshot each):** `gemini-3.5-flash` 503 overloaded, `gemini-3.5-flash-lite` 2.6 s,
  `gemini-4-hydrogen` and `gemini-4-helium` over 40 s. Re-measure before changing the order.
- **Second server (27 Dec):** `server.ts` + `server/` is a Node.js copy of `app/` for Google AI Studio.
  Keep prompts, scenarios and behaviour the same in both; run `npm test` and `npm run lint` as well as pytest.

## 4. File map

```
app/main.py        FastAPI routes, validation, rate limit, SSE streaming, merges Safe Browsing
app/gemini.py      ALL Gemini calls: check() JSON, train_stream() SSE, score() JSON; redact_numbers()
app/prompts.py     the three system prompts (CHECK, TRAIN, SCORE) — main quality lever
app/models.py      Pydantic models; Verdict and Scorecard are also Gemini response_schema
app/scenarios.py   the six practice scenarios (persona, goal, tactics)
app/links.py       URL extraction + Google Safe Browsing v4 lookup (non-AI)
app/config.py      settings from env vars
app/ratelimit.py   in-memory per-IP sliding window
static/index.html  page; static/app.js logic; static/i18n.js all UI strings (EN/HI/TE)
static/style.css   styles + bundled Noto fonts (static/fonts/)
samples/           fictional scam screenshots for demos (3 scams + 1 safe)
tests/test_app.py  pytest suite with fake Gemini + fake Safe Browsing
deploy.sh          one-command Cloud Run deploy (APIs, secrets, deploy, health check)
docs/              ARCHITECTURE.md, DEMO.md, SUBMISSION_CHECKLIST.md, ANTIGRAVITY_PLAN.md
```

API: `GET /api/health`, `GET /api/config`, `GET /api/scenarios`, `POST /api/check`,
`POST /api/train/stream` (SSE: chunk/done/error), `POST /api/train/score`.
`language` is always one of `English`, `Hindi`, `Telugu`.

## 5. Commands

```bash
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt                  # or: make install
cp .env.example .env                                 # then put GEMINI_API_KEY in .env
uvicorn app.main:app --reload --port 8080 --env-file .env   # or: make dev
python -m pytest -q                                  # or: make test
./deploy.sh                                          # needs PROJECT_ID + gcloud login
```

On Windows without `make`, run the underlying commands directly. `deploy.sh` needs Git Bash or WSL.

## 6. Rules for every change

1. **Run `python -m pytest -q` after every change.** All tests must pass before you say you're done.
   Add or update tests for any new behaviour (use the fake service pattern in `tests/test_app.py`;
   tests must never need a real API key or network).
2. **All AI goes through `app/gemini.py`** using `google-genai`. Model name only from `GEMINI_MODEL`
   (never hard-code a model in calls). Use structured output (`response_schema` with Pydantic)
   whenever the UI shows the result.
3. **Secrets:** never hard-code or log API keys; never commit `.env`; keys live in Secret Manager on Cloud Run.
4. **Translations:** any new UI text goes into `static/i18n.js` for **all three** languages.
   Never put user-visible English strings directly in `app.js`.
5. **Security:** insert server/AI text with `textContent` only (never `innerHTML`).
   Keep input validation, the rate limit and number redaction.
6. **Safety of the role-play:** fictional names, organisations, numbers and `example.com` links only;
   never real banks/brands/officials; never teach how to run a scam.
7. **Accessibility:** every result states its meaning in words, not colour alone; keep focus outlines.
8. **No data storage:** the server stays stateless. Do not add a database or store messages/images.
9. **Keep it small and working.** Prefer finishing and verifying one thing over starting many.
   Don't rename endpoints or fields without updating frontend, tests and docs together.
10. **Docs:** when behaviour changes, update `README.md` and `docs/ARCHITECTURE.md` in the same task.
11. **Never claim something works without running it.** Say plainly what you could not test.
12. **Ask the owner** before anything that costs money, changes Google Cloud settings,
    deletes files, or pushes to GitHub.

## 7. Definition of done (whole project)

- Real Gemini calls work for Check, Practise and Score in EN, HI and TE.
- All `samples/` images give sensible verdicts (3 scams → `scam`, delivery SMS → not `scam`).
- Deployed to Cloud Run; `/api/health` shows `api_key_configured: true`; URL works in incognito and on a phone.
- Public GitHub repo, CI green, README has the live URL and screenshots, no secrets in history.
- `docs/ARCHITECTURE.md` matches the code; `docs/DEMO.md` rehearsed; backup demo video recorded.
