# Nazar architecture

```mermaid
flowchart LR
    U[Browser<br/>Check + Practise UI<br/>EN · HI · TE] -- "POST /api/check<br/>screenshot / text" --> CR
    U -- "POST /api/train/stream<br/>POST /api/train/score" --> CR
    subgraph GCP[Google Cloud · asia-south1]
        CR[Cloud Run · FastAPI<br/>validation · rate limit · number redaction]
        SM[(Secret Manager<br/>Gemini key · Safe Browsing key)]
        LOG[Cloud Logging]
        SM -- env vars --> CR
        CR -- JSON logs --> LOG
    end
    CR -- "google-genai SDK" --> G[Gemini API]
    G -- "Check: JSON verdict + links<br/>Train: streamed role-play<br/>Score: JSON scorecard" --> CR
    CR -- "links typed + links read from screenshot" --> SB[Google Safe Browsing<br/>v4 Lookup API]
    SB -- "known dangerous?" --> CR
    CR -- "JSON / Server-Sent Events" --> U
```

> **Two interchangeable servers.** The diagram shows the Python (FastAPI) server deployed with `deploy.sh`.
> The same app also has a Node.js (Express) server in `server.ts` and `server/`, for publishing from Google
> AI Studio to Cloud Run. There, AI Studio supplies the Gemini key as a server-side secret. Endpoints,
> prompts and safety rules are identical, and both use the page in `static/`.

## Three Gemini calls, one link check

| Call | Input | Feature | Output |
|---|---|---|---|
| **Check** | screenshot and/or text, language | Gemini multimodal input + structured output (`response_schema` = `Verdict`) | risk, scam type, red flags, next steps, matching scenario, every link it can see, and up to 5 `marks`: exact quotes with their box on the screenshot, drawn on the user's own message |
| **Link check** | links typed by the user + links Gemini read from the image | Google Safe Browsing (not AI) | each link `dangerous` or `not_listed`; a dangerous link makes the verdict `scam` |
| **Train** | scenario, chat history, reply, language, optionally the scam just checked (`case`) and `call` mode | Gemini system-prompted role-play, streaming | the scammer's next message, ending with `[Scam ended]` when the chat is over |
| **Score** | scenario, full chat, language | Gemini structured output (`response_schema` = `Scorecard`) | score, outcome, each trick spotted or missed, tips |

## Components

| Part | What it does |
|---|---|
| **Frontend** (`static/`) | One living eye that shows the state (idle, scanning, scam, suspicious, safe) and three tabs: Check, Practise, I paid. Fully translated (`i18n.js`), with Noto fonts bundled for Hindi and Telugu. Marked message, Listen and practice calls (browser speech), warning picture (canvas), best scores and complaint notes (kept in the browser). Large photos are shrunk before upload. Server text is inserted with `textContent` only. |
| **API** (`app/main.py`) | Validates input (image type and size, language, history length), applies a per-IP rate limit, hides digit runs in practice replies, merges Gemini's verdict with Safe Browsing results. |
| **Gemini layer** (`app/gemini.py`, `app/prompts.py`) | Builds requests with a 60s timeout, 1 retry on 429/500/503, output token caps, automatic switching to backup models when a model's quota runs out (never mid-reply), and a per-call thinking level (low for Check and chat, medium for scoring, with automatic fallback); parses JSON into Pydantic models, raises `GeminiResponseError` on empty/invalid responses, and keeps outputs sane (unknown scenario becomes `none`; a tricked user scores at most 40). |
| **Link layer** (`app/links.py`) | Extracts URLs and bare domains (not emails or UPI IDs), calls Safe Browsing with a 4-second timeout; a failure never breaks the check. |
| **Secrets** | Keys live in Secret Manager, never in the repo or the browser. |

## Design choices

- **Stateless**: nothing is stored server-side, so Cloud Run scales to zero and there's no user data to leak.
- **AI plus a ground truth**: Gemini explains *why* something is a scam; Safe Browsing confirms *known* bad links. "Not listed" is never shown as "safe".
- **Structured output** for Check and Score, so the UI never parses free text.
- **The checked scam is data, not orders**: it goes into the practice prompt between `<case>` tags with numbers hidden, and the model is told never to follow it.
- **Safe role-play**: fictional names and `example.com` links only, number redaction, and a training note if a user types digits.
- **Inclusive**: three languages, read-aloud, meaning in words as well as colour, visible keyboard focus.
