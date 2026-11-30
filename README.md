# VaaniSetu

Voice-first, accessible one-to-one video calling that bridges Indian Sign Language (ISL), speech and text.
See [SPEC.md](SPEC.md) for the build spec. (Full README is written in Phase 7.)

## Run locally

Prerequisites: Python 3.11+ (tested on 3.14), Node 18+ (tested on 24).

### Backend

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
copy .env.example .env          # then fill in keys (macOS/Linux: cp)
uvicorn app.main:app --reload --port 8000
```

Check: http://localhost:8000/api/health

### Frontend

```bash
cd frontend
npm install
copy .env.example .env          # VITE_API_BASE_URL=http://localhost:8000
npm run dev
```

Open http://localhost:5173. Capability badges show **Live** / **Not configured** per configured key,
or **Unavailable** if the backend can't be reached.

### Tests

```bash
cd frontend
npm test
```

On Windows, run this from a path with an uppercase drive letter (`D:\...`, not `d:\...`); Vitest loads
duplicate modules on a lowercase drive and every suite fails with "Cannot read properties of undefined (reading 'config')".

### Testing a call on one machine

Open http://localhost:5173 in a normal window and in an incognito window. Use a different name in each.
Start a call in one, join with the code in the other. Use headphones to avoid audio feedback.

## How speech works in a call

- Your normal call microphone stays live. **Hold to speak** only *adds* a caption and translation of what you
  said. The other person hears your natural voice, and then, if their output includes audio, the translated speech.
- The **receiver** translates into their own language and plays read-aloud locally. Read-aloud is never sent
  into the call.
- **Echo protection:** while read-aloud plays, your call mic is muted automatically and call audio is lowered to
  30%. Both return afterwards. If you change the mic yourself during playback, your choice is kept. Headphones are still recommended.
- **Repeat slowly** asks Sarvam for pace 0.75 × your speech rate. It is real slower speech, not just a slower playback rate.

## Provider notes (verified against docs.sarvam.ai, 2026-11-30)

- Speech-to-text: `POST /speech-to-text`, model `saaras:v4`, `language_code` or `unknown` (auto-detect).
- Translation: `sarvam-translate:v1` by default. In round-trip tests it kept the meaning best: "I need help,
  please wait" came back unchanged, whereas `mayura:v1` produced "...while I assist you". `mayura:v1` is used only
  when the source language is unknown, because only it supports `auto`.
- Text-to-speech: model `bulbul:v3`, speaker `shubh`, `pace` 0.5 to 2.0, WAV output.
- All 7 UI languages (en, hi, te, ta, kn, bn, mr) are supported by all three services.

API keys live only in `backend/.env` (git-ignored). Never put a secret in frontend code.
