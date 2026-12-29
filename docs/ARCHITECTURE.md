# Nazar architecture

```mermaid
flowchart LR
    U["Browser<br/>Check · Practise · I paid<br/>EN · HI · TE"] -- "screenshot, voice note (16 kHz WAV) or text" --> CR
    U -- "practice replies" --> CR
    subgraph GCP["Google Cloud"]
        CR["Cloud Run · Node.js + Express<br/>validation · rate limits · number hiding"]
        SM[("Gemini key<br/>server-side secret")]
        LOG["Cloud Logging"]
        SM --> CR
        CR -- "errors" --> LOG
    end
    CR -- "@google/genai SDK" --> G["Gemini API"]
    G -- "Check: verdict, marks, transcript (JSON)<br/>Practise: streamed role-play<br/>Score: scorecard (JSON)<br/>Voice: speech (WAV)" --> CR
    CR -. "optional link check" .-> SB["Google Safe Browsing"]
    CR -- "JSON · Server-Sent Events · audio" --> U
```

> The diagram shows the **live app**: the Node.js server in `server.ts` and `server/`, published from Google AI Studio
> to Cloud Run. The first version of the server, in Python (`app/`), is kept for reference.
> Safe Browsing is built in but switched off in the live app, because it needs its own key.

## Four Gemini calls, one link check

| Call | Input | Feature | Output |
|---|---|---|---|
| **Check** | screenshot or voice note and/or text, language | Gemini multimodal input + structured output (`response_schema` = `Verdict`) | risk, scam type, red flags, next steps, matching scenario, every link it can see, and up to 5 `marks`: exact quotes with their box on the screenshot, drawn on the user's own message. For audio, also a word-for-word `transcript` with numbers hidden |
| **Link check** | links typed by the user + links Gemini read from the image | Google Safe Browsing (not AI) | each link `dangerous` or `not_listed`; a dangerous link makes the verdict `scam` |
| **Train** | scenario, chat history, reply, language, optionally the scam just checked (`case`) and `call` mode | Gemini system-prompted role-play, streaming | the scammer's next message, ending with `[Scam ended]` when the chat is over |
| **Score** | scenario, full chat, language | **Gemini 4** (`gemini-4-helium`, with the other models as backup), structured output (`response_schema` = `Scorecard`) | score, outcome, each trick spotted or missed, tips |
| **Voice** | the scammer's line, language | Gemini text-to-speech | WAV audio for practice calls. A greeting clip, recorded once with the same voice, covers the wait for the first line. One try per line (10 seconds for the first, 6 for the others), first two sentences; when a voice model reaches its limit, the next Gemini voice answers. A model over its daily limit rests until midnight Pacific time. The browser voice is the last backup |

## Components

| Part | What it does |
|---|---|
| **Frontend** (`static/`) | One living eye that shows the state (idle, scanning, scam, suspicious, safe) and three tabs: Check, Practise, I paid. Fully translated (`i18n.js`), with Noto fonts bundled for Hindi and Telugu. Voice notes are converted to 16 kHz WAV in the browser. Marked message, practice calls (Gemini voice, browser voice as backup), “Trap or Safe?” game (written examples, no AI), warning picture (canvas), best scores and complaint notes (kept in the browser). Large photos are shrunk before upload. Server text is inserted with `textContent` only. |
| **API** (`server/app.ts`) | Validates input (image and WAV type and size, language, history length), applies a per-IP rate limit, hides digit runs in practice replies, merges Gemini's verdict with Safe Browsing results. |
| **Gemini layer** (`server/gemini.ts`, `server/prompts.ts`) | Tries the main model (for scoring: Gemini 4), then the backups: 15 seconds each (12 for scoring), 40 for the last, 75 in total. Moves on at once when a model is overloaded, missing or out of quota, but never in the middle of a reply. Low thinking for speed. Checks every JSON reply before using it (an unknown scenario becomes `none`; a tricked user scores at most 40). |
| **Link layer** (`server/links.ts`) | Extracts URLs and bare domains (not emails or UPI IDs), calls Safe Browsing with a 4-second timeout; a failure never breaks the check. |
| **Secrets** | The Gemini key stays on the server: an AI Studio secret in the live app, Secret Manager with `deploy.sh`. Never in the repo or the browser. |

## Design choices

- **Stateless**: nothing is stored server-side, so Cloud Run scales to zero and there's no user data to leak.
- **AI plus a ground truth**: Gemini explains *why* something is a scam; Safe Browsing confirms *known* bad links. "Not listed" is never shown as "safe".
- **Structured output** for Check and Score, so the UI never parses free text.
- **The checked scam is data, not orders**: it goes into the practice prompt between `<case>` tags with numbers hidden, and the model is told never to follow it.
- **Safe role-play**: fictional names and `example.com` links only, number redaction, and a training note if a user types digits.
- **Inclusive**: three languages, read-aloud, meaning in words as well as colour, visible keyboard focus.
