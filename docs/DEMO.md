# 2-minute demo script

Practise this out loud at least three times. Have the live app open
(https://nazar-scam-check.ai.studio), with the pictures from `samples/` on your phone or laptop
and the language set to English.

## 0:00 – The problem (15 s)

> “Indians lost about ₹22,495 crore to cyber fraud in 2025, across more than 28 lakh reported cases.
> Scams work in the moment: a scary message, a deadline, a request for an OTP.
> Nazar, which means ‘watchful eye’, helps at that moment, and trains you before it comes.”

## 0:15 – See the trap (35 s)

1. Tap **WhatsApp from “police”**, then **Check it**. The eye scans while Gemini reads the picture.
2. The page turns red. Point at the numbered boxes: *“It doesn't just say scam. It shows where the tricks are, on the user's own message.”*
3. Tap **తెలుగు** or **हिन्दी** and back: *“for parents and grandparents.”* A new check answers in that language.

## 0:50 – Take the call (50 s)

1. Tap **Take the call**: *“Knowing isn't enough. People freeze on the phone, so Nazar rings you.”*
2. Turn the sound up and tap **Answer**. The AI scammer speaks, using the scam you just checked.
3. Tap the reply **“Police never arrest people on video calls. I'm hanging up.”** It pushes harder.
4. Tap **Hang up & score me** and show the score and the tricks.

> “Nazar lets you practise beating the exact scam you just received.”

## 1:40 – How it's built (20 s)

> “One Cloud Run service, published from Google AI Studio. Gemini does three jobs: it reads
> screenshots into a structured verdict, plays the scammer, and scores you. Numbers are hidden
> before text reaches Gemini, the server doesn't store messages, and it works in English, Hindi and Telugu.”

If a judge asks about links: the code can also check links with Google Safe Browsing, but that is
switched off in the live app because it needs its own key.
If there is time, open **I paid** and tap **Warn my family** on a verdict.

## Backup plan

- **Wi-Fi is slow**: switch to your phone's hotspot.
- **Gemini error or quota**: play the backup video (70 seconds, with voice and captions). It uses real screens from the live app.
- **A verdict looks wrong**: say so honestly and show another sample; judges value honesty.
- **Free quota is small** (about 20 requests a day per model on 27 Dec): one full demo uses about 4.
  Rehearse with the video, not the live app.
