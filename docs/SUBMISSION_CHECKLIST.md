# Sprint day checklist

## Before 28 Dec (event: Mon 28 Dec, Google Hyderabad, Block 1, DivyaSree Omega, Kothaguda; arrive 8:45 AM)
- [ ] Google Cloud project created, billing enabled
- [ ] `gcloud` installed and logged in (`gcloud auth login`)
- [ ] Gemini API key from AI Studio, and confirmed which models it can call
- [ ] Optional: Safe Browsing API enabled and a key created (see README)
- [ ] Asked the organisers whether code prepared before the day is allowed
- [ ] Practice deploy done with `./deploy.sh`, URL works in incognito
- [ ] Tried every file in `samples/` and all six practice scenarios, in all three languages
- [ ] Practised `docs/DEMO.md` out loud three times, and recorded a backup video of a full run
- [ ] Tuned `app/prompts.py` until the verdicts and the scammer feel right
- [ ] Public GitHub repo created from this template
- [x] Application submitted (12 Dec) and shortlisted (25 Dec)
- [ ] RSVP form submitted (deadline was 26 Dec, 12 noon)

## On the day (28 Dec: build 11:00–13:00 and 14:00–17:30, then continue from home)
- [ ] Demo script ready: check the digital-arrest sample → Practise this scam → score
- [ ] First deploy by midday, then redeploy after each working feature
- [ ] Update `docs/ARCHITECTURE.md` to match what you built
- [ ] Update the README: what it does, who it's for, screenshots
- [ ] Stop coding about 20 minutes before the countdown ends

## Submit (deadline: 29 Dec 2026, 11:59 PM IST)
- [ ] Cloud Run URL (open it in incognito first)
- [ ] `https://YOUR-URL.run.app/api/health` returns `"api_key_configured": true` (and `safe_browsing_configured` if you set it up)
- [ ] Source repo link (public)
- [ ] Architecture overview (link to `docs/ARCHITECTURE.md` or an exported diagram)

## After
- [ ] Keep the service running until judging is over
- [ ] Post with #GoogleCloud #GoogleDeepMind #GeminiBuildathon
