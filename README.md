# 🧿 Nazar

**Keeps an eye out for scams.** Check any suspicious message in seconds, then practise until no scammer can fool you.

*Nazar* means “watchful eye”: like the nazar charm, it’s there to protect you.

Indians lost about ₹22,495 crore to cyber fraud in 2025, across 28.15 lakh reported cases
(Ministry of Home Affairs / National Cyber Crime Reporting Portal data).
Nazar helps at both moments that matter:

- **Check:** upload a screenshot, or paste a message, link or UPI ID. The Nazar eye turns red, amber or
  green, and Gemini **marks the tricks on your own message or screenshot**.
- **Practise the scam you just received:** the AI scammer plays a copy of the message you checked, in a
  chat or as a **practice phone call**. Then you get a scorecard of tricks spotted and missed.
- **I paid:** if money is already gone, five clear steps, a 1930 call button and notes to copy for the report.

**What makes it different:** many tools stop at “this is a scam”. Nazar turns that exact scam into a rehearsal.

Everything works in **English, हिन्दी and తెలుగు**: the interface, Gemini’s answers and the read-aloud.

**Live demo:** https://nazar-scam-check-204971964417.asia-east1.run.app (short link: https://nazar-scam-check.ai.studio) · **Architecture:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · **Demo script:** [docs/DEMO.md](docs/DEMO.md)

**Working on this with an AI agent?** Start with [AGENTS.md](AGENTS.md) and the step-by-step [docs/ANTIGRAVITY_PLAN.md](docs/ANTIGRAVITY_PLAN.md).

Built for Gemini 4 Sprints, Hyderabad (Finance track) with the Gemini API, Google AI Studio and Cloud Run.
The live app uses `gemini-3.5-flash-lite` first, with `gemini-3.1-flash-lite`, `gemini-3.5-flash` and `gemini-4-hydrogen` as backups.

**Timeline:** the first version (Check, Practise, scorecard, three languages) was prepared before the event.
On 28 December: the new design and living eye, marked tricks, practice based on the checked scam, practice
calls, the “I paid” page, the family warning picture and practice progress.

## Screenshots

> Real screens from the live app, with real Gemini replies (28 Dec 2026).

| See the trap | The practice call rings | The AI scammer pushes back |
|---|---|---|
| <img src="docs/screenshots/live-verdict.jpg" width="200"> | <img src="docs/screenshots/live-ring.jpg" width="200"> | <img src="docs/screenshots/live-chat.jpg" width="200"> |
| **Your score** | **I paid: what to do now** | **Telugu** |
| <img src="docs/screenshots/live-scorecard.jpg" width="200"> | <img src="docs/screenshots/live-help.jpg" width="200"> | <img src="docs/screenshots/live-telugu.jpg" width="200"> |

## Features

| | |
|---|---|
| 📷 **Screenshot check** | Gemini reads SMS, WhatsApp, email or payment screenshots (multimodal) |
| 🎯 **See the trap** | Gemini returns the exact words (and their position in a screenshot), so tricks are marked on the user’s own message |
| 🧾 **Structured verdict** | Gemini returns typed JSON: risk, scam type, red flags, next steps, matching scenario, links |
| 🔗 **Link check** | Links typed in *or read from the screenshot* are checked with Google Safe Browsing; a known-dangerous link makes the verdict a scam (optional: needs its own key, off in the live app) |
| 📞 **Practice call** | A fake incoming call; the scammer speaks and you answer by tapping, typing or voice (where the browser supports it) |
| 🎭 **AI scammer practice** | Six scenarios, or a copy of the scam you just checked, streamed live; the scammer ends the chat when you resist or give in |
| 🏅 **Scorecard** | Score out of 100, each trick marked spotted or missed, tips for next time |
| 🌐 **3 languages** | Full UI translation plus Gemini output in English, Hindi or Telugu; choice is remembered |
| 🔊 **Listen** | Reads the verdict or score aloud in the chosen language (browser speech, for elderly or low-literacy users) |
| 📤 **Warn family** | Makes a warning picture in the chosen language and shares it on WhatsApp or the phone’s share sheet |
| 🆘 **I paid** | Steps to take after losing money, plus notes that stay on the device |
| 🛟 **Help built in** | 1930 helpline and cybercrime.gov.in on every screen |

## Scenarios

| Scenario | The scam |
|---|---|
| Digital arrest | Fake police officer, “parcel with drugs”, pay to clear your name |
| KYC update | “Account blocked today”, fake link, asks for OTP |
| Part-time job | Paid for liking videos, then a “registration” deposit |
| Courier parcel | Tiny redelivery fee through a card-stealing link |
| UPI refund | “Sent you money by mistake”: a collect request disguised as a refund |
| Stock tips group | Guaranteed returns, fake trading app, withdrawal “tax” |

Add one in `app/scenarios.py` (plus its Hindi and Telugu title in `static/i18n.js`).

## Safety by design

- All role-play uses fictional names, organisations, numbers and `example.com` links.
- Digit runs (OTPs, PINs, card and phone numbers) typed in Practise are replaced with
  `[number hidden]` on the server before anything reaches Gemini, and the UI warns first.
- No messages or screenshots are stored. Chat history lives only in the browser.
- Large photos are shrunk in the browser before upload.
- Verdicts and scores say their meaning in words as well as colour; keyboard focus is visible.

## Two servers, one app

The page in `static/` is shared. Pick whichever server suits where you deploy:

| Server | Files | Used for |
|---|---|---|
| **Node.js** (TypeScript, Express) | `server.ts`, `server/` | Google AI Studio, which publishes to Cloud Run |
| **Python** (FastAPI) | `app/`, `Dockerfile`, `deploy.sh` | Direct Cloud Run deploys and Antigravity |

Both have the same endpoints, prompts, scenarios and safety rules. If you change a prompt or scenario,
change it in both; `npm test` fails if they differ. One difference: the Node.js server gives up on a slow
model sooner (15 seconds, then the next model), because that is the one running live.

```bash
npm install
npm test                               # no API key needed
GEMINI_API_KEY=your-key npm run dev    # http://localhost:3000
```

## Project layout

```
app/
  main.py        routes, validation, rate limit, streaming
  gemini.py      Gemini calls: check (JSON), train (stream), score (JSON)
  prompts.py     the three system prompts (tune these!)
  links.py       link extraction + Google Safe Browsing lookup
  scenarios.py   training scenarios
  models.py      request/response schemas (also Gemini response schemas)
static/          index.html, app.js, i18n.js (translations), style.css, fonts/
samples/         fictional scam screenshots for demos
tests/           pytest suite (fake Gemini and Safe Browsing, no keys needed)
docs/            architecture, demo script, sprint-day checklist
deploy.sh        one-command Cloud Run deploy
```

## Run locally

```bash
python -m venv .venv && source .venv/bin/activate
make install
cp .env.example .env        # put your Gemini API key in .env
make dev                    # http://localhost:8080
make test
```

Try it with the images in `samples/`: three scams and one normal delivery SMS.

## Deploy to Cloud Run

Prerequisites: a Google Cloud project with billing turned on, and the `gcloud` CLI logged in.

```bash
export PROJECT_ID=your-project-id
export GEMINI_API_KEY=your-key              # only needed the first time
export SAFE_BROWSING_API_KEY=your-key       # optional, turns on the link check
./deploy.sh
```

The script enables the APIs, stores the keys in Secret Manager, deploys a public service named
`nazar` in `asia-south1` (Mumbai) and checks `/api/health`. Run it again after every change; keys
you've stored before are reused.

**Getting a Safe Browsing key:** in the Google Cloud console, enable the *Safe Browsing API* for
your project and create an API key (APIs & Services → Credentials), ideally restricted to that API.
The Safe Browsing API is for non-commercial use; a commercial version should use Google’s Web Risk API.

## Configuration

| Env var | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | — | API key (from Secret Manager on Cloud Run) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Any model your key can call |
| `GEMINI_FALLBACK_MODELS` | `gemini-3.1-flash-lite,gemini-3.5-flash,gemini-4-hydrogen` | Backup models tried in order when the main model hits its quota (429) or isn't available (404); a failed model is skipped for 1 min (per-minute quota), 1 h (daily quota) or 6 h (missing). Empty = no backups |
| `GEMINI_THINKING` | `low` | Thinking level for Check and the scammer chat (`minimal`/`low`/`medium`/`high`/`off`); lower is faster |
| `GEMINI_THINKING_SCORE` | `medium` | Thinking level for scoring |
| `SAFE_BROWSING_API_KEY` | — | Optional; turns on the link check |
| `APP_NAME` | `Nazar` | Title shown in the UI |
| `RATE_LIMIT_REQUESTS` / `RATE_LIMIT_WINDOW_SECONDS` | `30` / `60` | Per-IP limit |
| `MAX_IMAGE_BYTES` | 5 MB | Screenshot size limit |

## API

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/health` | — | status, model, which keys are set |
| GET | `/api/scenarios` | — | `[{id, title, teaser}]` |
| POST | `/api/check` | `{text?, image?, language}` | verdict + `links`, `link_checks[]`, `safe_browsing` (`checked` / `no_links` / `unavailable` / `off`) |
| POST | `/api/train/stream` | `{scenario_id, history[], message?, language}` | SSE: `chunk`, `done`, `error` |
| POST | `/api/train/score` | `{scenario_id, history[], language}` | `{score, outcome, summary, tricks[], tips[]}` |

`language` is `English`, `Hindi` or `Telugu`. `image` is `{mime_type, data_base64}`.
To start a practice chat, send no history and no message.

## Troubleshooting

- **429 "Too many requests"**: the per-IP rate limit or Gemini API quota was reached. Wait a minute and try again.
- **503 "GEMINI_API_KEY is not configured"**: rerun `./deploy.sh` with `GEMINI_API_KEY` exported (or set `GEMINI_API_KEY` in `.env` locally).
- **502 "The AI is busy right now" / model or quota error**: transient Gemini 429/500/503/timeout (the backend automatically retries once) or your key can't call `GEMINI_MODEL`. Pick an available model from AI Studio and set `GEMINI_MODEL`.
- **No link check section**: `SAFE_BROWSING_API_KEY` isn't set (`/api/health` shows `safe_browsing_configured`).
- **"Listen" says no voice**: the device has no speech voice for that language; Android and most laptops have Hindi, Telugu varies.
- **Odd verdicts or a scammer breaking character**: tune `app/prompts.py`.

## Credits

Fonts: Noto Sans Devanagari and Noto Sans Telugu (SIL Open Font License, `static/fonts/OFL.txt`).
