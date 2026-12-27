# Nazar — complete plan for Google Antigravity

How to use this file:

- 👤 **You do it**: steps that need your accounts, money or decisions.
- 🤖 **Paste into Antigravity**: copy the prompt in the grey box into the Agent panel.
- ✅ **Done when**: check this before moving to the next phase.

Antigravity reads `AGENTS.md` (project root) automatically, so every prompt below can be short.
Do the phases **in order**. One phase = one Antigravity conversation. If the agent shows you an
implementation plan, read it and approve it before it starts changing files.

| Phase | What | When | Time |
|---|---|---|---|
| 0 | Set up your laptop and open the project | Dec 13 | 30 min |
| 1 | First real test with Gemini | Dec 13–14 | 1 h |
| 2 | Make the answers good (prompt tuning) | Dec 14–15 | 2 h |
| 3 | Make it robust (errors, limits, cost) | Dec 15–16 | 1 h |
| 4 | Polish the UI and test on a phone | Dec 16–17 | 1 h |
| 5 | Deploy to Cloud Run | Dec 17–18 | 1 h |
| 6 | Put it on GitHub | Dec 18–19 | 30 min |
| 7 | Demo practice and backup video | Dec 19–22 | 1 h |
| 8 | Build day (Mon 28 Dec) | Dec 28 | all day |
| 9 | Submit (by 29 Dec, 11:59 PM IST) and after | Dec 28–29 → results | 15 min |

---

## Phase 0 — Set up (👤 you)

1. Install **Python 3.12**, **Git**, and the **Google Cloud CLI** (`gcloud`).
   On Windows, also install **Git Bash** (comes with Git) to run `deploy.sh`.
2. Install **Google Antigravity** and sign in with your Google account.
3. Unzip `nazar.zip`. In Antigravity: **Open Folder → nazar**.
4. Get a Gemini API key: **aistudio.google.com/apikey → Create API key**.
   Note which models AI Studio lets this key use.
5. In the `nazar` folder, copy `.env.example` to `.env` and paste the key after `GEMINI_API_KEY=`.
   Never share or commit this file.

🤖 **Prompt 0 — check the setup**

```
Read AGENTS.md and docs/ANTIGRAVITY_PLAN.md fully. Then:
1. Create a Python virtual environment in .venv and install requirements-dev.txt.
2. Run the test suite (python -m pytest -q) and report the result.
3. Confirm .env exists and GEMINI_API_KEY is set (do NOT print the key).
4. Confirm .env is listed in .gitignore.
Do not change any code in this step. Give me a short report of what works and what's missing.
```

✅ Done when: 39 tests pass, `.env` has a key, `.env` is git-ignored.

---

## Phase 1 — First real test with Gemini

🤖 **Prompt 1 — real smoke test**

```
Goal: prove every AI feature works with the REAL Gemini API, using my key in .env.

1. Start the app locally (uvicorn app.main:app --port 8080 --env-file .env).
2. Create scripts/smoke_test.py that calls the running app over HTTP (use httpx) and checks:
   - GET /api/health returns api_key_configured: true
   - POST /api/check with each image in samples/ (base64) in English, and the KYC sample in Hindi and Telugu
   - POST /api/check with a pasted text scam message
   - POST /api/train/stream for "kyc_update": opening message, then one user reply
   - POST /api/train/score on that short chat
   Print a compact table: endpoint, language, status code, risk/score, seconds taken.
   The script must exit with a clear message (not a crash) if the server isn't running.
3. Run it. If the model name in GEMINI_MODEL is rejected or unavailable for my key,
   list the models my key can use (with the google-genai SDK) and tell me which one
   to put in .env. Do not change the default in code without asking me.
4. Fix any real bugs you find (e.g. JSON parsing, empty responses, SDK changes),
   add a test for each fix, and make sure python -m pytest -q still passes.
5. Report: what worked, what failed, what you changed, and anything you could not test.
```

👤 If the agent says the model isn't available: update `GEMINI_MODEL` in `.env` to the model it suggests.

✅ Done when: the smoke test passes for all rows; the 3 scam samples come back `scam`, the delivery SMS does not.

---

## Phase 2 — Make the answers good (prompt tuning)

🤖 **Prompt 2A — build an evaluation set**

```
Create tests/eval/cases.json with 24 realistic, fictional test messages for Nazar's Check mode:
- 12 scams covering: fake KYC, digital arrest, job/task scam, courier fee, UPI refund/collect request,
  investment group, lottery/prize, electricity bill disconnection, fake customer care number,
  fake police video-call threat, loan app harassment, fake government scheme.
- 6 suspicious-but-unclear messages.
- 6 genuinely safe messages (bank OTP for a transaction the user made, delivery update, college notice,
  friend asking to meet, real-looking bank alert with no link or request, appointment reminder).
Mix English, Hindi (Devanagari), Telugu, and Hinglish. Use only fictional names, numbers and
example.com links. Each case: id, language, text, expected_risk ("scam"|"suspicious"|"safe").

Then create scripts/eval_check.py that sends every case to the running app's /api/check,
waits 1 second between calls, and prints: id, expected, got, pass/fail, and the scam_type.
At the end print accuracy, and list every case where a scam was NOT marked scam,
and every safe message that WAS marked scam (these two are the important errors).
Run it once and show me the results. Do not change prompts yet.
```

🤖 **Prompt 2B — tune the Check prompt**

```
Using the eval results, improve CHECK_PROMPT in app/prompts.py.
Targets: every scam case → "scam"; no safe case → "scam"; red flags specific to the message;
next steps practical; output language matches the requested language (Hindi in Devanagari,
Telugu in Telugu script). Keep the JSON schema unchanged.
Change the prompt in small steps, re-run scripts/eval_check.py after each change,
and stop when targets are met or after 4 rounds. Show me a before/after accuracy table.
Keep python -m pytest -q passing.
```

🤖 **Prompt 2C — tune the scammer and the scoring**

```
Test Practise mode for real. For each of the 6 scenarios in app/scenarios.py, run two chats via the API:
(a) a user who resists firmly in 3 replies, (b) a user who gives in (agrees to pay or share a code).
Check that the scammer: stays in character, writes 1–4 sentences, uses only fictional names and
example.com links, escalates pressure, ends with "[Scam ended]" in both cases, never ends before
2 user replies, and gives the training note if the user types numbers.
Check that scoring gives "safe" with a high score for (a), "tricked" with ≤40 for (b), and lists
tricks that actually appeared in the chat.
Fix TRAIN_PROMPT, SCORE_PROMPT or the scenario text where needed. Also run one chat each in
Hindi and Telugu. Save the transcripts to tests/eval/practice_transcripts.md and summarise problems found and fixed.
```

✅ Done when: eval accuracy is high and no scam is marked safe; all 6 scenarios end properly in both directions.

---

## Phase 3 — Make it robust

🤖 **Prompt 3 — errors, limits and cost**

```
Make Nazar robust for live judging. In app/gemini.py and app/main.py:
1. Add a timeout to Gemini calls and ONE automatic retry on 429/500/503 errors (short backoff).
   Never retry more than once.
2. Handle a blocked or empty Gemini response (response.text empty / safety block / invalid JSON):
   return a clear 502 with a friendly message instead of crashing.
3. Set sensible max_output_tokens for check, train and score so costs stay low.
4. In the frontend, show friendly translated error messages for 429 (too many requests),
   502 (AI busy, try again) and network failure. Add the new strings to static/i18n.js in all 3 languages.
5. Add tests (fake service) for: retry then success, retry then fail, empty response, invalid JSON.
Keep python -m pytest -q passing and update README Troubleshooting.
```

✅ Done when: tests pass; turning Wi-Fi off and on during a check shows a friendly error, not a broken page.

---

## Phase 4 — Polish the UI and test on a phone

🤖 **Prompt 4 — UI review**

```
Open the app in the browser and review it at phone size (375px wide) and desktop size,
in English, Hindi and Telugu, for both Check and Practise.
Fix: anything cut off or overlapping, buttons too small to tap (<44px), unclear loading states,
text that doesn't change language, and anything that looks unfinished.
Then run a Lighthouse accessibility check and fix issues until it scores 90+.
Take screenshots of: the Check screen with a SCAM verdict, the Practise chat, and the scorecard,
save them in docs/screenshots/, and add them to the README.
Do not change the overall design or colours unless something is broken. Keep tests passing.
```

👤 Open the app on your own phone (same Wi-Fi, `http://<your-laptop-IP>:8080` with `--host 0.0.0.0`) and try one check.

✅ Done when: it looks clean on a phone in all three languages; screenshots are in the README.

---

## Phase 5 — Deploy to Cloud Run

👤 **You do these first** (they involve money and your Google account):

1. Go to **console.cloud.google.com** → create a project (e.g. `nazar-sprint`) → **turn on billing**.
2. **Billing → Budgets & alerts → Create budget** (e.g. ₹500) with email alerts. Protects you from surprise costs.
3. In a terminal: `gcloud auth login` then `gcloud config set project YOUR_PROJECT_ID`.
4. Optional link check: enable **Safe Browsing API** in the console and create an API key
   (APIs & Services → Credentials), restricted to that API.

🤖 **Prompt 5 — deploy and verify**

```
Deploy Nazar to Cloud Run using ./deploy.sh (on Windows use Git Bash).
My project ID is: <PROJECT_ID>. GEMINI_API_KEY is in .env — export it from there for this run
without printing it. [Optional: SAFE_BROWSING_API_KEY is also in .env.]
Ask me before running the deploy, and show me the exact command first.
After it deploys:
1. Open /api/health and confirm api_key_configured is true.
2. Run scripts/smoke_test.py against the live URL (add a --base-url option if needed).
3. Check Cloud Run logs for errors.
4. Tell me the live URL and anything that failed.
If the deploy fails, read the error, explain it simply, and fix it (APIs not enabled, permissions,
build errors). Do not change billing or delete anything.
```

👤 Open the live URL in **incognito** and on your **phone's mobile data**.

✅ Done when: live URL works for Check and Practise from your phone.

---

## Phase 6 — Put it on GitHub

👤 Create an empty **public** repo on github.com named `nazar` (no README, no licence — we have them).

🤖 **Prompt 6 — publish safely**

```
Prepare the repo for a public GitHub push:
1. git init (if needed). Confirm .env, .venv and __pycache__ are ignored.
2. Search every file to be committed for anything that looks like an API key or secret
   (e.g. "AIza", "key=", long random strings). Stop and tell me if you find any.
3. Replace https://YOUR-URL.run.app in README.md and docs with my live URL: <LIVE_URL>.
4. Make a first commit with a clear message, add remote https://github.com/<USERNAME>/nazar.git,
   and show me the push command. Ask me before pushing.
5. After pushing, check that the GitHub Actions CI run passes; fix it if not.
```

✅ Done when: repo is public, CI is green, README shows the live URL and screenshots.

---

## Phase 7 — Demo practice and backup (👤 mostly you)

1. Rehearse `docs/DEMO.md` out loud 3 times with a timer (2 minutes).
2. Record a screen video of the full demo on the **live URL** as a backup (OBS or your phone).
3. Ask the organisers (GDG Cloud Hyderabad): *"Can we bring code we prepared before the sprint,
   or must everything be built on the day? Are teams allowed, and what size?"*

🤖 **Prompt 7 — final pre-event check**

```
Do a final pre-event check of Nazar against AGENTS.md section 7 (definition of done)
and docs/SUBMISSION_CHECKLIST.md. Run all tests, the smoke test against the live URL,
and the eval script. Make sure docs/ARCHITECTURE.md matches the code exactly.
Give me a checklist with ✅/❌ for each item and fix anything small. List anything I must do myself.
```

---

## Phase 8 — Build day, Monday 28 December (Google Hyderabad, Block 1, DivyaSree Omega, Kothaguda; arrive by 8:45 AM)

Agenda: 9–10 check-in and breakfast · 10–11 keynote and briefing · 11–1 Build Sprint 1 · 1–2 lunch ·
2–5:30 Build Sprint 2, then continue from home. **Final submission: 29 Dec, 11:59 PM IST.**

👤 Bring: laptop + charger, phone hotspot, logins for Google Cloud, GitHub and AI Studio.
Check your email for the shortlist/venue confirmation first.

**Choose your path based on the organisers' answer:**

### Path A — you may bring your code (most likely)

Spend the day adding 1–2 features live, then redeploy. Do them in this priority order;
stop adding features at 3:00 PM.

🤖 **Prompt 8A-1 — report helper (highest value)**

```
Add a "Report this scam" helper to the Check verdict (only for scam/suspicious).
It opens a panel with a ready-to-copy complaint summary for cybercrime.gov.in, generated by Gemini
from the verdict: what happened, date (today), scam type, red flags, and amounts/links mentioned
(with placeholders the user fills in). Add a Copy button and a link to https://cybercrime.gov.in.
Nazar never submits anything itself. Use structured output, add the endpoint, translations (EN/HI/TE)
and tests. Keep everything in AGENTS.md rules. Redeploy with ./deploy.sh after I approve.
```

🤖 **Prompt 8A-2 — QR code check**

```
Add QR-code scam checking to Check mode: if the uploaded screenshot contains a QR code,
decode it in the browser (bundle a small QR library locally in static/vendor, no CDN),
show the decoded text, and send it with the image to /api/check so Gemini and Safe Browsing
can judge it (UPI collect links and payment QRs are a common scam). Add translations and tests.
```

🤖 **Prompt 8A-3 — "what changed" for judges**

```
Add a CHANGELOG.md section "Built at Gemini 4 Sprints, 28 Dec 2026" listing exactly what was
added today, and update docs/ARCHITECTURE.md and the README to match. Then run all tests,
redeploy, and run the smoke test against the live URL.
```

### Path B — everything must be built on the day

Start an empty folder, copy only `AGENTS.md` and `docs/ANTIGRAVITY_PLAN.md` into it, and:

🤖 **Prompt 8B — rebuild from the spec**

```
Build Nazar from scratch today, exactly as described in AGENTS.md (sections 1, 2, 4 and 6).
Work in this order and get each step WORKING and DEPLOYED before the next:
1. FastAPI app + /api/health + Dockerfile + deploy to Cloud Run (public). Deploy before 11:00.
2. /api/check with Gemini structured output (Verdict schema) + simple page with upload,
   verdict card (colour AND words), 1930 helpline. Redeploy.
3. /api/train/stream (SSE scammer role-play, 3 scenarios first) + /api/train/score + chat UI. Redeploy.
4. Hindi and Telugu (UI strings + Gemini output). Redeploy.
5. Rate limit, number redaction, tests, README and ARCHITECTURE.md.
Use google-genai, model from GEMINI_MODEL, key from Secret Manager. Show me a plan first.
```

### Both paths — the last hour

- **5:00 PM (28 Dec):** stop adding features for the on-site part. 🤖 *"Run all tests, redeploy, run the smoke test on the live URL, and tell me if anything is broken."*
- **5:20 PM:** 👤 open the URL in incognito and on your phone. Check `/api/health`.
- **Evening of 28 Dec / 29 Dec:** keep improving from home if you like, but submit early.
- **By 29 Dec, 11:59 PM IST (aim for 29 Dec, 8 PM):** 👤 submit the Cloud Run URL, GitHub link and `docs/ARCHITECTURE.md` link.

---

## Phase 9 — Submit and after (👤 you)

1. Collect your swag once your challenge is verified.
2. Post on LinkedIn with a screenshot/video and **#GoogleCloud #GoogleDeepMind #GeminiBuildathon**.
3. **Keep the Cloud Run service and API key alive** until results are announced (judging takes days).
4. After results: lower costs (`gcloud run services update nazar --min-instances 0`), and keep
   the repo public as portfolio proof.

---

## When something goes wrong — universal prompts

🤖 **Fix an error**

```
This error happened: <paste the full error or describe what you saw>.
Find the root cause, explain it in one or two simple sentences, fix it, add a test that would have
caught it, and run python -m pytest -q. Follow AGENTS.md rules.
```

🤖 **Deploy failed**

```
./deploy.sh failed with this output: <paste output>. Explain what went wrong in simple words and
fix it. If it needs something only I can do in the Google Cloud console (billing, permissions,
enabling an API), give me exact click-by-click steps instead of guessing.
```

🤖 **Gemini answers are bad**

```
Gemini gave a bad answer for this input: <paste input and output>. It should have been <what you expected>.
Add this as a case in tests/eval/cases.json, improve the relevant prompt in app/prompts.py,
re-run scripts/eval_check.py, and show me before/after. Don't break other cases.
```

🤖 **I'm lost — status check**

```
Read AGENTS.md and docs/ANTIGRAVITY_PLAN.md, look at the current code and git history,
and tell me: which phase I'm in, what's done, what's broken, and the single next thing to do.
```
