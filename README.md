# 🧿 Nazar

**Keeps an eye out for scams.** Check any suspicious message in seconds, then practise until no scammer can fool you.

*Nazar* means “watchful eye”: like the nazar charm, it’s there to protect you.

Indians lost about ₹22,495 crore to cyber fraud in 2025, across 28.15 lakh reported cases
(Ministry of Home Affairs / National Cyber Crime Reporting Portal data).
Nazar helps at both moments that matter:

- **Check:** upload a screenshot or a **voice note**, record a call, or paste a message, link or UPI ID. The Nazar eye turns red, amber or
  green, and Gemini **marks the tricks on your own message, screenshot or call transcript**.
- **Practise the scam you just received:** the AI scammer plays a copy of the message you checked, in a
  chat or as a **practice phone call with a Gemini voice**. Then you get a scorecard of tricks spotted and missed.
- **Trap or Safe?** An 8-card swipe game to warm up. Written examples, so it works even without AI.
- **I paid:** if money is already gone, five clear steps to tick off, a 1930 call button and notes to copy for the report.

**What makes it different:** many tools stop at “this is a scam”. Nazar turns that exact scam into a rehearsal.

Everything works in **English, हिन्दी and తెలుగు**: the interface, Gemini’s answers and the read-aloud.

**Live demo:** https://nazar-scam-check-204971964417.asia-east1.run.app (short link: https://nazar-scam-check.ai.studio) · **Architecture:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · **Demo script:** [docs/DEMO.md](docs/DEMO.md)

**Working on this with an AI agent?** Start with [AGENTS.md](AGENTS.md) and the step-by-step [docs/ANTIGRAVITY_PLAN.md](docs/ANTIGRAVITY_PLAN.md).

Built for Gemini 4 Sprints, Hyderabad (Finance track) with the Gemini API, Google AI Studio and Cloud Run.
**Gemini 4** (`gemini-4-helium`) scores the practice chats. `gemini-3.5-flash-lite` does the checks and plays the scammer, because it answers fastest,
with `gemini-3.1-flash-lite`, `gemini-3.5-flash` and `gemini-4-helium` as backups. If Gemini 4 is busy, a backup gives the score.

**Timeline and tools**

- Before the event: the first version (Check, practice chat, scorecard, three languages).
- 28 December: new design, marked tricks, practice from the checked scam, practice calls, the “I paid” page, the
  family warning picture and practice progress.
- 29 December, built in **Google AI Studio** by its Gemini agent: the shield logo, voice-note and call checking,
  the Gemini voice for practice calls, the “Trap or Safe?” game, the six scammer characters (they peek at the laptop screen and get caught),
  the scanner, Gemini 4 for scoring, the full-screen call, the “I paid” steps, the animations and the laptop layout.
- AI tools used: Google AI Studio's Gemini agent, Google Antigravity, and Claude for earlier code, testing, documents and the demo video.

## Screenshots

> The app's own screens on 29 Dec 2026 (version 22), showing Gemini replies recorded on 28 and 29 December. The scammer's lines are shortened.

| | |
|---|---|
| <img src="docs/screenshots/home.jpg" alt="Home screen with an example" width="420"><br>**Home**, with a drawn example that catches the tricks | <img src="docs/screenshots/scam-found.jpg" alt="Tricks marked on a screenshot" width="420"><br>**Check**: tricks marked on the message |
| <img src="docs/screenshots/scammers.jpg" alt="Six cartoon scammers" width="420"><br>**Practise**: six scammers to beat | <img src="docs/screenshots/scam-call.jpg" alt="Full-screen practice call" width="420"><br>**The call**: Gemini speaks, you answer |
| <img src="docs/screenshots/score.jpg" alt="Scorecard" width="420"><br>**Score**: every trick, spotted or missed | <img src="docs/screenshots/i-paid.jpg" alt="Five steps after losing money" width="420"><br>**I paid**: five steps and notes for the report |
| <img src="docs/screenshots/scanner.jpg" alt="The scanner with its list of tricks to look for" width="420"><br>**The scanner**, while Gemini reads the message | |

## Features

| | |
|---|---|
| 📷 **Screenshot check** | Gemini reads SMS, WhatsApp, email or payment screenshots (multimodal) |
| 🎯 **See the trap** | Gemini returns the exact words (and their position in a screenshot), so tricks are marked on the user’s own message |
| 🧾 **Structured verdict** | Gemini returns typed JSON: risk, scam type, red flags, next steps, matching scenario, links |
| 🔗 **Link check** | Links typed in *or read from the screenshot* are checked with Google Safe Browsing; a known-dangerous link makes the verdict a scam (optional: needs its own key, off in the live app) |
| 📞 **Practice call** | A fake incoming call. A greeting recorded once with Gemini's voice plays as soon as you answer, while Gemini prepares the first live line; the scammer speaks and you answer by tapping, typing or voice (where the browser supports it) |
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

## Two servers

| Server | Files | Used for |
|---|---|---|
| **Node.js** (TypeScript, Express) | `server.ts`, `server/`, `Dockerfile`, `deploy.sh` | **The live app**, published from Google AI Studio to Cloud Run |
| **Python** (FastAPI) | `app/`, `tests/` | The first version, kept for reference. It has the same prompts, but no voice-note checking and no Gemini voice |

## Project layout

```
server.ts, server/
  app.ts         routes, validation, rate limits, streaming
  gemini.ts      every Gemini call: check, practice chat, score, voice
  prompts.ts     the system prompts
  scenarios.ts   the six practice scenarios
  links.ts       link extraction + Google Safe Browsing lookup
static/          index.html, app.js, i18n.js (three languages), style.css, fonts/, samples/
app/, tests/     the first version of the server, in Python
samples/         fictional scam screenshots for demos
docs/            architecture, demo script, checklist
Dockerfile, deploy.sh   one-command Cloud Run deploy
```

## Run locally

```bash
npm install
GEMINI_API_KEY=your-key npm run dev    # http://localhost:3000
npm run lint && npm test               # no API key needed
```

Get a free key at https://aistudio.google.com/apikey. Try the sample buttons on the first screen,
or the images in `samples/`: three scams and one normal delivery SMS.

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
| `GEMINI_SCORE_MODEL` | `gemini-4-helium` | Tried first for scoring only, then the normal order. Empty = normal order |
| `GEMINI_FALLBACK_MODELS` | `gemini-3.1-flash-lite,gemini-3.5-flash,gemini-4-helium` | Backup models tried in order when the main model hits its quota (429) or isn't available (404); a failed model is skipped for 1 min (per-minute quota), 1 h (daily quota) or 6 h (missing). Empty = no backups |
| `GEMINI_THINKING` | `low` | Thinking level for Check and the scammer chat (`minimal`/`low`/`medium`/`high`/`off`); lower is faster |
| `GEMINI_THINKING_SCORE` | `low` | Thinking level for scoring |
| `GEMINI_TTS_MODEL` | `gemini-3.8-flash-lite-tts` | Voice for practice calls |
| `GEMINI_TTS_FALLBACK_MODELS` | `gemini-3.8-flash-tts,gemini-3.1-flash-tts-preview` | Backup voices, tried when the main one reaches its limit. If all fail, the browser voice is used |
| `SAFE_BROWSING_API_KEY` | — | Optional; turns on the link check |
| `RATE_LIMIT_REQUESTS` / `RATE_LIMIT_WINDOW_SECONDS` | `30` / `60` | Per-IP limit |

## API

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/health` | — | status, model, which keys are set |
| GET | `/api/scenarios` | — | `[{id, title, teaser}]` |
| POST | `/api/check` | `{text?, image? or audio?, language}` | verdict + `marks[]`, `transcript`, `links`, `link_checks[]`, `safe_browsing` (`checked` / `no_links` / `unavailable` / `off`) |
| POST | `/api/train/stream` | `{scenario_id, history[], message?, language}` | SSE: `chunk`, `done`, `error` |
| POST | `/api/train/score` | `{scenario_id, history[], language}` | `{score, outcome, summary, tricks[], tips[]}` |

`POST /api/speak` with `{text, language}` returns the scammer's line as WAV (at most 8 per visitor in 10 minutes).

`language` is `English`, `Hindi` or `Telugu`. `image` and `audio` are `{mime_type, data_base64}`; audio is WAV up to 2.5 MB.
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
