# 2-minute demo script

Practise this out loud at least three times. Have the live app open
(https://nazar-scam-check.ai.studio), with the pictures from `samples/` on your phone or laptop
and the language set to English.

## 0:00 – The problem (15 s)

> “Indians lost about ₹22,495 crore to cyber fraud in 2025, across more than 28 lakh reported cases.
> Scams work in the moment: a scary message, a deadline, a request for an OTP.
> Nazar, which means ‘watchful eye’, helps at that moment, and trains you before it comes.”

## 0:15 – Check (40 s)

1. Upload `samples/scam_digital_arrest_whatsapp.png` and tap **Check it**.
2. While it loads: *“Gemini reads the screenshot itself. Nothing is typed in.”*
3. Point at the red **SCAM** card: the scam type, the red flags, and *“what to do”, including 1930*.
4. Switch the language to **తెలుగు** or **हिन्दी** and back to English: *“for parents and
   grandparents who don't read English.”* The menus change at once; a new check answers in that language.

## 0:55 – Practise (45 s)

1. Tap **Practise this scam** on the verdict.
2. The AI scammer opens as a fake police officer.
3. Reply: *“Police never arrest people on video calls. I'm hanging up and calling the cyber
   helpline myself.”* (Avoid typing numbers: Nazar stops to warn you before sending them.)
4. It pushes harder. Tap **End & score me**: the **scorecard** shows the score, the tricks and tips.

> “One tap from a real scam to a safe rehearsal of it.”

## 1:40 – How it's built (20 s)

> “One Cloud Run service, published from Google AI Studio. Gemini does three jobs: it reads
> screenshots into a structured verdict, plays the scammer, and scores you. Numbers are hidden
> before text reaches Gemini, the server doesn't store messages, and it works in English, Hindi and Telugu.”

If a judge asks about links: the code can also check links with Google Safe Browsing, but that is
switched off in the live app because it needs its own key.

## Backup plan

- **Wi-Fi is slow**: switch to your phone's hotspot.
- **Gemini error or quota**: play `Nazar backup demo.mp4` (2 minutes, no sound) and speak this script over it.
- **A verdict looks wrong**: say so honestly and show another sample; judges value honesty.
- **Free quota is small** (about 20 requests a day per model on 27 Dec): one full demo uses about 4.
  Rehearse with the video, not the live app.
