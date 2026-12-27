# 2-minute demo script

Practise this out loud at least three times. Have the app open on the live Cloud Run URL,
with `samples/` ready to upload and the language set to English.

## 0:00 – The problem (15 s)

> “Indians lost about ₹22,495 crore to cyber fraud in 2025, across more than 28 lakh reported cases.
> Scams work in the moment: a scary message, a deadline, a request for an OTP.
> Nazar, which means ‘watchful eye’, helps at that moment, and trains you before it comes.”

## 0:15 – Check (40 s)

1. Upload `samples/scam_digital_arrest_whatsapp.png`.
2. While it loads: *“Gemini reads the screenshot itself. Nothing is typed in.”*
3. Point at the red **SCAM** card: the scam type, the red flags, and *“what to do”, including 1930*.
4. If the link check is on, upload `samples/scam_kyc_sms.png` too and point at the
   **Google Safe Browsing** section: *“links read from the image are checked against Google’s list
   of dangerous sites.”*
5. Switch the language to **हिन्दी** and check again: the whole app and the answer change.
   Tap **🔊 सुनें** for a few seconds: *“for parents and grandparents who don’t read English.”*

## 0:55 – Practise (45 s)

1. Tap **Practise this scam** on the verdict.
2. The AI scammer opens. Reply with something hesitant: *“Which branch are you calling from?”*
3. It pushes harder. Reply firmly: *“I will call the bank myself on the number on my card.”*
4. The scammer gives up, and the **scorecard** appears: score, tricks spotted and missed, tips.

> “One click from a real scam to a safe rehearsal of it.”

## 1:40 – How it's built (20 s)

> “One Cloud Run service. Gemini does three jobs: it reads screenshots into a structured verdict,
> plays the scammer, and scores you. Google Safe Browsing double-checks links. Keys are in
> Secret Manager, nothing is stored, and it works in English, Hindi and Telugu.”

## Backup plan

- **Wi-Fi is slow**: switch to your phone's hotspot; keep a screen recording of a full run as a last resort.
- **Gemini error or quota**: show the recording, then explain the architecture slide.
- **A verdict looks wrong**: say so honestly and show another sample; judges value honesty.
