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

Backend tests (quality gate and assistant route):

```bash
cd backend
python -m unittest discover -s tests
```

On Windows, run the frontend tests from a path with an uppercase drive letter (`D:\...`, not `d:\...`); Vitest loads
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

## Voice commands and the assistant

- **Hold for assistant** (violet, robot icon) is separate from **Hold to speak**. Normal conversation is never
  treated as a command. While it is held, your call microphone is muted, so the other person doesn't hear the command.
- Pipeline: record, speech-to-text in your language, translate to English if needed, then a **rule-based matcher**
  (`src/agents/voiceCommand.ts`, no AI guessing). The orchestrator checks the command is valid on this screen, runs it,
  and confirms on screen and (if your output includes audio) aloud, in your output language.
- Home: "start a call" (the code is shown large and read digit by digit), "join call 4 8 2 1 9 0" (read back, then
  "yes" or Confirm), "change language to Telugu". Indian-script numerals and number words ("four", "oh", "double
  five") are understood.
- In a call: mute / unmute, camera on/off, captions on/off, change language, repeat, repeat slowly, summarise,
  questions ("when is the appointment?"), end call (asks for "yes" or Confirm).
- **Assistant panel**: Summarise and Ask a question. Answers come only from this call's transcript, which is sent
  in English with each request and not stored on the server. A server-side **quality gate** drops cited lines that
  don't exist. If nothing valid is cited, or an extracted detail doesn't appear in a cited line, the answer is shown
  as **Please verify**. Every answer quotes its source lines with timestamps.

## ISL Teach Mode (Limited prototype)

> **Sign recognition: Limited prototype.** Recognises only the phrases this user has taught on this device. It is
> not a general ISL translator and has not been validated with fluent Deaf signers. A general model trained with
> Deaf ISL users is our next phase.

- MediaPipe Hand Landmarker (2 hands) runs **in the browser**. Video frames never leave the device; only the
  recognised phrase text is sent. The WASM runtime and model are served locally (`public/mediapipe`, `public/models`).
- Features: wrist-relative, scale-normalised landmarks (z down-weighted), presence flags, and wrist position. Empty
  frames are trimmed, then each sample is resampled to 32 frames.
- Classifier: k-NN (k = 3). The rejection threshold is the 95th percentile of leave-one-out correct-match distances ×
  1.2. A distance above the threshold returns "I don't recognise that sign", and confidence below 0.6 returns
  "Please sign again". **Nothing but a recognised sign is ever sent.**
- Samples are stored in `localStorage` (`vaanisetu.isl.samples.v1`) as compact vectors only, with Export, Import
  and Delete all.
- To become a real model: consented data from fluent Deaf ISL signers, evaluation on signers held out from training,
  face and body landmarks, and a temporal neural model.

## Provider notes (verified against docs.sarvam.ai, 2026-11-30)

- Speech-to-text: `POST /speech-to-text`, model `saaras:v4`, `language_code` or `unknown` (auto-detect).
- Translation: `sarvam-translate:v1` by default. In round-trip tests it kept the meaning best: "I need help,
  please wait" came back unchanged, whereas `mayura:v1` produced "...while I assist you". `mayura:v1` is used only
  when the source language is unknown, because only it supports `auto`.
- Text-to-speech: model `bulbul:v3`, speaker `shubh`, `pace` 0.5 to 2.0, WAV output.
- All 7 UI languages (en, hi, te, ta, kn, bn, mr) are supported by all three services.
- LLM: `LLM_PROVIDER=anthropic` uses the official Anthropic Python SDK with structured JSON output (default model
  `claude-haiku-5-5`). `LLM_PROVIDER=openai_compatible` posts to `{LLM_BASE_URL}/chat/completions` with a JSON-schema
  response format. Our demo setup uses Gemini `gemini-3.1-flash-lite` via Google's OpenAI-compatible endpoint with
  `LLM_REASONING_EFFORT=minimal`, which answers in about 2 s. `gemini-2.5-flash` is no longer offered to new keys, and
  `gemini-3.8-flash` returned "high demand" errors during testing.

API keys live only in `backend/.env` (git-ignored). Never put a secret in frontend code.
