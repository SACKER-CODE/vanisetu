# VaaniSetu — 12-Hour Prototype Build Spec (for Claude Code)

> **Product:** Voice-first, accessible one-to-one video calling that bridges Indian Sign Language (ISL), speech and text.
> **Deadline:** Online prototype submission, today. Total build budget: 12 hours.
> **This file replaces the full product spec for today's build.** The full spec remains the long-term design; anything cut here is listed in Section 14 as "designed, not built".

---

## 0. How to use this file with Claude Code

Save this file in the repo root as `SPEC.md`. Then drive the build one phase at a time:

```
Read SPEC.md fully. Do Phase 0 only. Stop and tell me what to verify.
```
```
Phase 0 verified. Do Phase 1 only. Stop and tell me what to verify.
```

### Rules for Claude Code (follow strictly)

1. Work **one phase at a time**. At the end of each phase, stop, list exactly what the human should test, and wait.
2. **Never fake functionality.** No hardcoded transcripts, no canned recognition results, no prerecorded audio presented as live AI. If a key or capability is missing, show the status **"Not configured"** in the UI and continue building around it.
3. **Verify external APIs against current docs before coding against them** (Sarvam, LiveKit, MediaPipe, LLM provider). Endpoint paths, parameter names and model IDs in this file are expected values, not guarantees. If something differs, follow the docs and note it in the README.
4. API keys live **only** in `backend/.env`. Never put a secret in frontend code.
5. Prefer the simplest thing that works. Do not add Supabase, Redis, auth, Docker or group calls.
6. Keep code readable: small modules, typed interfaces, no circular imports.
7. If a phase is running long, stop and propose a smaller version rather than leaving half-working code.

---

## 1. Product principles (unchanged from full spec)

1. **Communication first:** the video call must keep working even if an AI service fails.
2. **Voice-first, not voice-only:** every voice action also has a visible, keyboard-operable control.
3. **Meaning before fluency:** never invent or silently "fix" uncertain recognition or translation.
4. **Human agency:** users can repeat, replay, correct, or choose another output.
5. **Privacy by default:** nothing is recorded or stored on the server. Transcript download only on explicit user action.
6. **Honest capability labels:** every AI feature shows **Live**, **Limited**, or **Not configured**.

Do not require anyone to declare a disability. Users choose input/output preferences, nothing more.

---

## 2. What we are building today (hard scope)

| Feature | Status target today |
|---|---|
| One-to-one video call via 6-digit room code | Live |
| Per-participant preferences (input, output, language) | Live |
| Push-to-talk speech → text captions for the other person | Live |
| Translation into the receiver's language | Live |
| Text-to-speech for receivers who choose audio | Live |
| "Repeat" and "Repeat slowly" of the last received message | Live |
| Text input (type a message) | Live |
| Push-to-talk voice commands (rule-based, fixed list) | Live |
| Conversation summary + detail extraction with source references | Live if LLM key set, else Not configured |
| ISL phrase recognition via **Teach Mode** (user-recorded samples, in-browser) | **Limited** (labelled honestly, see Section 7) |
| Capability status badges + clear error messages | Live |

### Explicitly NOT building today

Wake word, streaming partial captions, server-side media worker, Supabase/auth/database, transcript persistence on server, group calls, sign avatar, general/open ISL translation, PWA install.

---

## 3. Architecture for today

One central **orchestrator** routes everything. Five **agents** are small modules with typed inputs/outputs. Agents never call each other; only the orchestrator calls agents. Provider API calls go through the backend so keys stay server-side.

```mermaid
flowchart TD
    subgraph Browser [Each participant's browser]
      UI[React UI] --> ORCH[Orchestrator]
      ORCH --> VC[Voice Command Agent - rules]
      ORCH --> SIGN[Sign Recognition Agent - MediaPipe + kNN]
      ORCH --> STT[Speech Recognition Agent]
      ORCH --> LANG[Translation Agent]
      ORCH --> ASSIST[Conversation Assistant Agent]
      ORCH --> DEL[Delivery: captions, TTS queue, screen-reader announcements]
    end
    STT --> API[FastAPI backend]
    LANG --> API
    DEL --> API
    ASSIST --> API
    API --> SARVAM[Sarvam: STT, Translate, TTS]
    API --> LLM[LLM provider: summary/extract]
    API --> LKTOKEN[LiveKit token issuing]
    ORCH <--> LK[LiveKit Cloud room: audio, video, data messages]
```

### Key design decisions (do not change without asking)

- **Video/audio transport:** LiveKit Cloud. The call never waits on AI.
- **Speech:** push-to-talk records a short clip in the browser, encodes it as **16 kHz mono 16-bit PCM WAV in the browser**, sends it to the backend, which calls Sarvam's REST speech-to-text. (No streaming today. Browser-side WAV encoding avoids codec mismatches.)
- **Messages between participants:** LiveKit data messages (reliable). The **sender** transmits the original text and source language. The **receiver's** orchestrator translates into the receiver's own language and plays TTS locally if their output preference includes audio. This means preferences never need to be shared between participants.
- **TTS plays locally in the receiver's browser**, never published into the call. Local playback alone does **not** prevent echo: speakers leak into the receiver's live mic, and browser echo cancellation does not reliably cover `<audio>` playback. Therefore: **while TTS plays, the receiver's LiveKit mic is auto-muted** (and restored afterwards unless the user muted it themselves), and remote call audio is ducked to ~30% volume. The UI recommends headphones for audio-output users.
- **ISL recognition runs entirely in the signer's browser.** No video frames leave the device for AI processing. Only the recognised phrase text is sent as a message.
- **Voice commands are rule-based**, not LLM-based: fast, predictable, testable.

---

## 4. Tech stack

| Layer | Choice |
|---|---|
| Frontend | React + TypeScript + Vite, Tailwind CSS, Lucide React icons, React Router |
| Call | `livekit-client` + `@livekit/components-react` (custom layout using hooks, not the prebuilt `VideoConference`, so we control the signer layout and can access the local camera track) |
| Sign vision | `@mediapipe/tasks-vision` `HandLandmarker` (VIDEO mode, `numHands: 2`), runs in browser |
| Backend | Python 3.11+, FastAPI, Uvicorn, Pydantic, `httpx`, `python-dotenv`, `livekit-api` |
| STT / Translate / TTS | Sarvam AI via provider adapters |
| LLM (assistant only) | Provider adapter; `LLM_PROVIDER` = `anthropic` or `openai_compatible` |
| Storage | In-memory only (backend: active room codes; browser: transcript + ISL samples in localStorage) |

Use current stable versions. Pin them in `package.json` and `requirements.txt`. (The dev machine runs Python 3.14 and Node 24; the pinned versions must have wheels and builds for these.)

---

## 5. Repository structure

```text
vaanisetu/
├── SPEC.md
├── README.md
├── frontend/                        # (repo root = this folder; no extra vaanisetu/ level)
│   ├── index.html
│   ├── package.json
│   ├── vite.config.ts
│   ├── .env.example                 # VITE_API_BASE_URL only
│   └── src/
│       ├── main.tsx
│       ├── App.tsx                  # routes
│       ├── types.ts                 # shared types (events, messages, prefs)
│       ├── config/languages.ts      # language list + codes
│       ├── orchestrator/
│       │   └── orchestrator.ts      # the ONLY router between agents
│       ├── agents/
│       │   ├── voiceCommand.ts      # rule-based intent matching
│       │   ├── signRecognition.ts   # landmark features + kNN classifier
│       │   ├── speechRecognition.ts # calls /api/stt
│       │   ├── translation.ts       # calls /api/translate
│       │   └── assistant.ts         # calls /api/assistant
│       ├── delivery/
│       │   ├── ttsQueue.ts          # queue, pause, replay, slow replay
│       │   ├── captions.ts
│       │   └── announcer.ts         # aria-live announcements
│       ├── media/
│       │   ├── wavRecorder.ts       # mic → 16 kHz mono WAV Blob
│       │   └── handTracker.ts       # MediaPipe setup + landmark stream
│       ├── state/                   # preferences, transcript (React context)
│       ├── components/              # buttons, badges, caption panel, overlay
│       └── pages/
│           ├── Home.tsx
│           ├── Preferences.tsx
│           ├── Lobby.tsx
│           ├── Call.tsx
│           ├── TeachSigns.tsx
│           └── CallEnd.tsx
└── backend/
    ├── requirements.txt
    ├── .env.example
    └── app/
        ├── main.py                  # FastAPI app, CORS, routes
        ├── config.py                # env loading, capability flags
        ├── schemas.py               # Pydantic models
        ├── calls.py                 # room codes + LiveKit tokens
        ├── quality_gate.py          # validates assistant output against sources
        └── providers/
            ├── base.py              # STT/Translation/TTS/LLM interfaces
            ├── sarvam.py
            └── llm.py
```

---

## 6. Backend API (FastAPI)

All request/response bodies are Pydantic models. Every response that comes from an AI provider includes a `status` field using this vocabulary:

`success | partial | low_confidence | failed | unsupported | cancelled | not_configured`

Errors return a clear human-readable `message` the frontend can show and speak. Never log transcript text or audio; log only route, status, duration, error code.

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/health` | Returns `{ ok, capabilities: { livekit, stt, translate, tts, llm } }`, each `"live"` or `"not_configured"` based on which env vars are set. (Sign capability is derived in the frontend: **Limited** if taught samples exist, else **Not configured**. If health is unreachable, all backend badges show **Unavailable**.) |
| POST | `/api/calls` | Create a room. Returns `{ code }`: a random 6-digit numeric code stored in an in-memory set |
| POST | `/api/calls/{code}/token` | Body `{ display_name }`. Validates the code exists and matches `^\d{6}$`. Returns `{ token, livekit_url }`. Token: identity = random UUID, name = display_name, grant = join only that room, TTL 2 hours |
| POST | `/api/stt` | Multipart: `audio` (WAV), `language_code` (or `unknown` for auto-detect if provider supports it). Returns `{ status, text, language_code }`. Reject clips > 30 s or > 5 MB |
| POST | `/api/translate` | `{ text, source_language_code, target_language_code }` → `{ status, original_text, translated_text, source_language_code, target_language_code }`. If source == target, return the original without calling the provider |
| POST | `/api/tts` | `{ text, language_code, pace? }` → `{ status, audio_base64, mime_type }` |
| POST | `/api/assistant` | `{ action: "SUMMARIZE" | "EXTRACT_DETAIL" | "ANSWER_FROM_TRANSCRIPT", transcript: [{id, speaker, text, ts}], question? }` → `{ status, answer, source_ids, extracted_value?, uncertain }` |

### Sarvam adapter (verify against https://docs.sarvam.ai before coding)

- Expected: auth header `api-subscription-key`; REST endpoints for speech-to-text, translate, and text-to-speech; language codes like `hi-IN`, `te-IN`; TTS returns base64 audio. Confirm current model names (STT: Saarika/Saaras family; TTS: Bulbul family; translation model), file-format and duration limits, and whether TTS supports a `pace` parameter.
- Implement behind `SpeechToTextProvider`, `TranslationProvider`, `TextToSpeechProvider` interfaces in `providers/base.py`.
- Timeouts: 20 s per call, one retry on network error only. Map provider errors to our status vocabulary.
- If an unsupported language pair is requested, return `unsupported` with a clear message. Never silently substitute a language.

### LLM adapter

- `LLM_PROVIDER=anthropic` uses the Anthropic Messages API; `openai_compatible` uses `LLM_BASE_URL` + `/chat/completions`. If `LLM_API_KEY` is empty, `/api/assistant` returns `not_configured`.
- System prompt for the assistant (adapt, keep the constraints):
  > You answer only from the numbered transcript lines provided. Return JSON only: `{"answer": string, "source_ids": string[], "extracted_value": string|null, "uncertain": boolean}`. Cite the ids of every line you used. If the transcript does not contain the answer, say so and set `uncertain` true. Never invent facts. Never give medical, legal or financial advice. Keep answers under 60 words.

### Quality gate (`quality_gate.py`)

After the LLM responds: parse JSON safely; drop any `source_ids` not present in the transcript; if no valid sources remain, set `uncertain: true`; for `EXTRACT_DETAIL`, if `extracted_value` does not appear (case-insensitive, whitespace-normalised) in at least one cited line, set `uncertain: true`. The UI shows uncertain answers with "Please verify" and the quoted source line.

---

## 7. ISL Teach Mode (the honest sign-recognition approach)

We have no ISL dataset today. Instead of faking recognition, the app lets a signer **teach it their own signs** and then recognises them during the call. This is real computer vision and real classification, scoped honestly.

### Robustness rules (amendments)

- **Trim** leading and trailing frames with no hands detected *before* resampling. Apply the "no hands in > 70% of frames" check to the raw, untrimmed capture.
- **Handedness:** the selfie view mirrors MediaPipe's Left/Right labels. Use one convention (raw MediaPipe label, unmirrored video fed to the model) everywhere, in both Teach and Call.
- **z coordinate:** down-weight it to 0.25 (it is noisy).
- **Threshold:** the 95th-percentile leave-one-out distance × a safety factor of 1.2. Teach page includes a **"Test a sign"** box so the user can try random hand-waving before the call.
- **Storage:** store only the resampled 32-frame vectors, rounded to 4 decimals, never raw frames (localStorage limit ≈ 5 MB). Show the storage used.
- **Hidden video:** position the MediaPipe `<video>` offscreen (1×1 px, `opacity: 0`), never `display: none` (browsers throttle it). If the camera is off, the sign button shows "Camera off".
- **Status mapping:** the classifier's `recognized` status maps to `success` in `AgentResult`.

### Required on-screen label (exact wording can be refined, meaning must not change)

> **Sign recognition: Limited prototype.** Recognises only the phrases this user has taught on this device. It is not a general ISL translator and has not been validated with fluent Deaf signers. A general model trained with Deaf ISL users is our next phase.

### Teach page (`TeachSigns.tsx`)

- Default phrase list (user can add/remove): "Hello", "Thank you", "I need help", "Yes", "No", "Please wait". Team must learn these from ISLRTC reference videos so they are real ISL signs.
- For each phrase: a **Record sample** button. Hold the button (mouse/touch) **or** press and hold Space while it is focused. While held, collect landmark frames. Minimum 0.5 s, maximum 4 s.
- Target 5+ samples per phrase. Show sample count per phrase.
- Show **leave-one-out accuracy** per phrase and overall once each phrase has ≥ 3 samples. This is a genuine (small) evaluation; display it with the sample counts, never as a general accuracy claim.
- Store samples in `localStorage` under `vaanisetu.isl.samples.v1`. Provide **Export JSON**, **Import JSON**, and **Delete all** buttons.
- Live camera preview with landmark overlay drawn on a canvas.

### Feature extraction (`signRecognition.ts`)

Per frame, from `HandLandmarker` results (up to 2 hands, 21 landmarks each, x/y/z):

1. Order hands by handedness (Left slot, Right slot). Missing hand → zeros + a presence flag of 0.
2. For each present hand: subtract wrist (landmark 0); divide by the distance from wrist to middle-finger MCP (landmark 9). This makes features position- and scale-invariant.
3. Add each wrist's position relative to frame centre (captures where the sign happens).
4. Concatenate → one vector per frame.

Per sample: linearly resample the frame sequence to **32 frames**, flatten to one vector.

### Classifier

- k-nearest-neighbours, k = 3, Euclidean distance on the flattened vectors.
- Output for a capture: `{ status, recognized_text, confidence, nearest_distance, model_version: "isl-teach-knn-v1" }`.
- **Confidence:** fraction of the k neighbours that agree with the top label, multiplied by a distance factor that falls toward 0 as `nearest_distance` exceeds the calibrated threshold.
- **Threshold calibration:** in Teach Mode, compute leave-one-out nearest distances for correct matches and set the threshold at roughly the 95th percentile. Store it with the samples.
- Status rules: no hands detected in > 70% of frames → `failed` ("I couldn't see your hands"). Distance above threshold → `unsupported` ("I don't recognise that sign"). Confidence < 0.6 → `low_confidence` ("Not sure. Please sign again"). Otherwise `recognized`.
- Only `recognized` results are sent to the other participant. Others are shown to the signer only, with a **Sign again** prompt. Never send a guess.

### During the call

- The signer holds **Hold to sign** (button or Space). On release, classify and show the result with confidence **to the signer first** for 2 seconds with **Send** / **Cancel** (auto-send after 2 s if not cancelled; make the auto-send a preference that defaults on).
- Run MediaPipe on a hidden `<video>` element fed from the local LiveKit camera track (`MediaStream` from the track's `mediaStreamTrack`), so the camera is not opened twice.
- If no samples exist, the sign button shows **Not configured: teach signs first** and links to Teach Mode.
- Never crop or cover the signer's hands, face, or upper body with captions or controls.

---

## 8. Messages between participants

Sent over LiveKit reliable data messages (topic `vaanisetu`). Validate every incoming message shape; ignore invalid ones.

```ts
type ChatMessage = {
  type: "message";
  id: string;                 // uuid
  sender_name: string;
  source: "speech" | "sign" | "text";
  original_text: string;
  source_language_code: string;   // sign phrases are labelled en-IN
  confidence?: number;            // present for sign and speech if available
  ts: string;                     // ISO-8601
};
```

Receiver pipeline (in the orchestrator): validate → append to transcript → translate to receiver output language if different → show caption (translated text large, original text smaller underneath, plus source icon: mic / hand / keyboard) → if output includes audio, enqueue TTS → announce via `aria-live="polite"` for screen-reader users.

Keep a deduplication set of message ids.

**Sender side:** the sender also appends its own outgoing message to its local transcript (otherwise summaries are one-sided).

**Transcript lines** store `{ id, speaker, source, original_text, source_language_code, english_text?, ts }`. `english_text` is filled lazily (translate to `en-IN` when needed). The assistant receives English text so the quality gate's substring check compares like with like; the UI quotes the original line.

**Transcript storage:** in memory only (React state). Not in localStorage. It is cleared when the tab closes or on **Clear transcript**; download only on explicit action.

### Internal orchestrator event shape

```ts
type AgentResult<T> = {
  correlation_id: string;
  agent: "voice_command" | "sign_recognition" | "speech_recognition" | "translation" | "assistant";
  status: "success" | "partial" | "low_confidence" | "failed" | "unsupported" | "cancelled" | "not_configured";
  result?: T;
  confidence?: number;
  error_message?: string;
  model_version?: string;
};
```

All agents return `AgentResult`. The orchestrator decides what to deliver, never the agent.

---

## 9. Voice commands (rule-based)

Separate button from normal speech: **Hold for assistant** (distinct colour, icon, and label). Never treat normal conversation as a command.

Flow: record → `/api/stt` in user's input language → if not English, `/api/translate` to `en-IN` → lowercase → keyword match → orchestrator validates → execute → spoken + visual confirmation.

| Intent | Example phrases (after translation to English) | Action |
|---|---|---|
| `CREATE_CALL` (Home only) | "start a call", "create a call", "new call" | Create room, then speak the code digit by digit: "Your call code is 4 8 2 1 9 0" and show it large |
| `JOIN_CALL` (Home only) | "join call 482190", "join 4 8 2 1 9 0" | Extract 6 digits; read them back and ask for confirmation |
| `MUTE_MIC` / `UNMUTE_MIC` | "mute", "unmute" | Toggle LiveKit mic |
| `TOGGLE_CAMERA` | "camera off", "camera on" | Toggle camera |
| `TOGGLE_CAPTIONS` | "captions on/off" | Toggle captions |
| `CHANGE_LANGUAGE` | "change language to Telugu", "speak in Hindi" | Update output language; confirm |
| `REPEAT_MESSAGE` | "repeat", "say that again" | Replay last received message at normal speed |
| `REPEAT_SLOW` | "repeat slowly", "slower" | Replay at 0.75 speed (Sarvam `pace` if supported, otherwise `audio.playbackRate = 0.75` with pitch preserved) |
| `SUMMARIZE` | "summarise", "summary" | Call assistant |
| `EXTRACT_DETAIL` | "what was the ...", "when is ...", "how much ..." | Call assistant with the question |
| `END_CALL` | "end call", "hang up" | Ask "End the call? Say yes or press Confirm." Require confirmation |
| Unknown | anything else | "Sorry, I didn't catch a command. You can say: repeat, summarise, mute, end call." |

Match "repeat slowly" before "repeat". Unit-test the matcher with at least 25 phrases.

**Amendments:**
- **While "Hold for assistant" is held, the LiveKit mic is muted** (restored on release), so commands are not heard by the other person.
- **Digit normalisation before `JOIN_CALL` matching:** convert Devanagari/Telugu/Tamil/Kannada/Bengali numerals to ASCII, and English number words ("four", "eight", "oh"/"zero") to digits, on both the raw STT text and the translated text. Accept a match from either.
- Where Sarvam offers direct speech-to-English (speech-to-text-translate), the command path may use it instead of STT followed by translate.

---

## 10. Screens

1. **Home** — Name, tagline "Different ways to communicate. One way to connect." Buttons: Start a call, Join a call (6-digit input), Preferences, Teach signs. A **Hold for assistant** button for voice-first use. Capability status badges from `/api/health`.
2. **Preferences** — Display name; input methods (voice, sign, text; multiple allowed); output (captions, audio, both); output language; speech rate; caption size (S/M/L/XL); high contrast toggle. Saved to localStorage. Editable mid-call from a panel.
3. **Lobby** — Camera preview, mic level meter, permission status with clear recovery instructions if denied, call code displayed large with a Copy button, Join button. Speak "Ready to join call 4 8 2 1 9 0. Press Join or say join." if audio output is on.
4. **Call** — Large remote video; local video small; signer video never covered. Caption panel beside the video on desktop and below the video on mobile (never overlapping). Controls (all labelled, keyboard operable): Mic, Camera, Captions, Hold to speak, Hold to sign, Type message, Hold for assistant, Repeat, Repeat slowly, Pause audio, Assistant panel, End call. Status chip for AI: Processing / Uncertain / Unavailable / Done.
5. **Assistant panel** — Summarise, Ask a question, results with quoted source lines and timestamps, "Please verify" for uncertain answers, Read aloud button.
6. **Call end** — Confirm end; optional summary; **Download transcript** (explicit action, plain .txt); **Clear transcript**; Return home. Nothing is saved on the server.

### Accessibility checklist (must pass before submission)

- Every icon button has an accessible name; no meaning conveyed by colour alone.
- Full keyboard operation with visible focus rings; hold-to-talk works with Space on the focused button.
- `aria-live="polite"` region for new messages and status changes; `assertive` only for errors and call ending. Don't spam: batch rapid status changes.
- Touch targets ≥ 44×44 px. Text scales with browser zoom up to 200% without breaking layout.
- High-contrast mode meets WCAG AA contrast.
- Every spoken confirmation has a visual equivalent, and vice versa.

---

## 11. Audio and TTS behaviour

- `wavRecorder.ts`: capture mic via `getUserMedia` (separate from LiveKit is acceptable if mic sharing fails; prefer reusing the LiveKit mic track), downsample to 16 kHz mono, encode 16-bit PCM WAV. Record at the AudioContext's native rate and downsample in code (Firefox throws when a 16 kHz context is connected to a mic source). Use an AudioWorklet, not ScriptProcessor. If the LiveKit mic is muted (its track is silent), fall back to a separate `getUserMedia` stream for the clip.
- Hold-to-talk keyboard handling: `preventDefault` on Space keydown, ignore key auto-repeat, stop on keyup **and** on blur.
- TTS text over the provider's per-request character limit is split into sentence chunks and queued in order.
- The LiveKit mic stays live as normal during the call; Hold to speak only **adds** a caption/translation of what was said. The other participant hears the natural voice plus, if their output includes audio and their language differs, the translated TTS afterwards. Document this behaviour in the README.
- `ttsQueue.ts`: one item plays at a time; new items queue; **Pause**, **Resume**, **Stop** controls; never start TTS while the local user is holding any talk button; cache the last 10 delivered audio clips for replay.

---

## 12. Error handling (every one must show a message AND, if audio output is on, speak it)

| Situation | Behaviour |
|---|---|
| Camera/mic permission denied | Explain how to enable in the browser; allow joining with text only |
| LiveKit disconnect | "Connection lost, reconnecting..." with retry; call controls stay visible |
| Backend unreachable | Badges switch to Unavailable; call continues; text messages still work over LiveKit |
| STT / translate / TTS failure | Show original text if available; "Translation unavailable, showing original" |
| Unsupported language pair | Say so; offer to show original; never substitute |
| Sign not recognised / low confidence | Signer sees "Please sign again"; nothing sent |
| Assistant not configured | "Summary is not configured in this prototype" |

---

## 13. Environment

`backend/.env.example`:

```bash
APP_ENV=development
CORS_ORIGINS=http://localhost:5173

LIVEKIT_URL=
LIVEKIT_API_KEY=
LIVEKIT_API_SECRET=

SARVAM_API_KEY=

LLM_PROVIDER=anthropic          # anthropic | openai_compatible
LLM_API_KEY=
LLM_MODEL=                      # default for anthropic: claude-haiku-5-5 (fast)
LLM_BASE_URL=                   # only for openai_compatible
```

Room codes live in memory: run the backend with **one worker**. A backend restart invalidates open codes (documented limitation).

`frontend/.env.example`:

```bash
VITE_API_BASE_URL=http://localhost:8000
```

Language list (`config/languages.ts`): English `en-IN`, Hindi `hi-IN`, Telugu `te-IN`, Tamil `ta-IN`, Kannada `kn-IN`, Bengali `bn-IN`, Marathi `mr-IN`. Enable a language in the UI only after confirming Sarvam supports it for STT, translation and TTS; otherwise show it disabled with a reason.

**Testing on two devices:** camera/mic need HTTPS on anything other than localhost. Use a tunnel (e.g. `cloudflared` or `ngrok`) for both frontend and backend, or deploy frontend to Vercel and backend to Render. Update `CORS_ORIGINS` and `VITE_API_BASE_URL` accordingly.

---

## 14. Build phases and time budget

| Phase | Hours (cumulative) | Deliverable | Human verifies |
|---|---|---|---|
| 0. Setup | 0:00–0:45 | Repo scaffold, both apps run, `/api/health` shows capability flags, `.env.example` files | Health badges show correct Live/Not configured |
| 1. Call | 0:45–2:45 | Home, Lobby, Call pages; room codes; tokens; two-browser video call; mic/camera toggles; text messages over data channel | Two browsers (one incognito) see/hear each other; typed message arrives |
| 2. Speech path | 2:45–4:45 | WAV recorder, `/api/stt`, `/api/translate`, `/api/tts`, receiver-side translation, captions, TTS queue, Repeat / Repeat slowly | Speak Hindi on A, B (Telugu + audio) sees caption and hears Telugu; slow replay works |
| 3. ISL Teach Mode | 4:45–7:30 | Hand tracker + overlay, Teach page, kNN + threshold, leave-one-out accuracy, Hold to sign in call | Teach 5 phrases × 5 samples; signing in call delivers correct phrase as Telugu audio on the other side; random hand-waving returns "don't recognise" |
| 4. Commands + assistant | 7:30–9:00 | Rule matcher + tests, `/api/assistant` + quality gate, assistant panel, voice-created call with spoken code | "Start a call" by voice works; "repeat slowly" works; summary cites real lines |
| 5. Polish + resilience | 9:00–10:00 | Accessibility checklist, error states, preferences mid-call, call-end screen | Keyboard-only run-through; deny camera permission; kill backend mid-call |
| 6. Deploy + record | 10:00–11:00 | HTTPS deployment or tunnel; **record the demo video** | Video recorded and watched once |
| 7. Submit | 11:00–12:00 | README, screenshots, submission | Submitted |

**If Phase 4 runs long:** cut `EXTRACT_DETAIL` first and keep `SUMMARIZE`. **Deployment:** prefer a `cloudflared` tunnel from the dev machine over Vercel + Render on the day. **Demo:** use two devices, or headphones on one; never two speakers in one room.

**Hard rules:** record a rough backup demo video as soon as Phase 2 works end to end. Stop adding features at hour 10:00 no matter what. If Phase 3 overruns by more than 45 minutes, ship the hand-tracking overlay with sign recognition marked "Not configured" and move on.

---

## 15. Acceptance tests for today

1. Two browsers/devices join the same 6-digit code and exchange live audio/video.
2. Each participant sets their own input, output and language preferences; changes apply mid-call.
3. Push-to-talk speech produces a caption on the other side in the receiver's language.
4. Receivers with audio output hear TTS in their language; Pause, Repeat and Repeat slowly work on the actual last message.
5. A taught sign, performed live, goes through MediaPipe + kNN and arrives as a phrase with confidence; an untaught gesture returns "not recognised" and sends nothing.
6. Voice commands: CREATE_CALL, CHANGE_LANGUAGE, REPEAT_MESSAGE, REPEAT_SLOW, SUMMARIZE, END_CALL (with confirmation) all work through the orchestrator.
7. Summary and detail answers cite real transcript lines; unsupported answers are marked uncertain.
8. Permission denial, backend failure and network loss produce clear recovery messages.
9. Nothing is stored on the server; transcript download only on explicit action.
10. Essential call controls work with keyboard only and announce to screen readers.
11. Nothing hardcoded or prerecorded is presented as live AI.

---

## 16. Demo video script (3–4 minutes)

1. **(0:00)** Problem in one sentence; show the capability badges.
2. **(0:20)** Teach Mode: show the landmark overlay, record a sample, show leave-one-out accuracy and the "Limited prototype" label.
3. **(0:50)** Participant A (voice-first, Telugu audio) holds Hold for assistant: "Start a call." App speaks the code.
4. **(1:10)** Participant B (signer, captions) joins with the code.
5. **(1:30)** B signs "I need help." B sees the result + confidence; A hears it in Telugu.
6. **(1:55)** B performs an untaught gesture: app says it doesn't recognise it and sends nothing. (This shows honesty; keep it in.)
7. **(2:10)** A replies by voice in Telugu/Hindi; B sees large captions with the original underneath.
8. **(2:30)** A: "Repeat slowly." Then "Summarise." Summary appears with cited lines.
9. **(2:55)** End call: confirmation, optional transcript download, nothing saved.
10. **(3:10)** Architecture slide + "Live / Limited / Next phase" table + roadmap (fluent-signer dataset, continuous ISL, streaming captions, wake word, group calls).

---

## 17. README must include

- One-paragraph pitch.
- Setup: prerequisites, env vars, run commands for backend and frontend, two-device testing instructions.
- Architecture diagram and the orchestrator/agent explanation.
- **Capability table:** Live / Limited / Not built (from Section 2), with the reason for each limitation.
- ISL Teach Mode honesty statement (Section 7 label) and how it would become a real model: consented data from fluent Deaf ISL signers, held-out signer evaluation, face and body landmarks, temporal neural model.
- Known limitations: push-to-talk only, per-utterance captions (not streaming), language coverage depends on provider, not a replacement for professional interpreters in medical or legal settings.
- Privacy: no recording, no server storage, keys server-side only.

---

## 18. Reference docs (check before coding against them)

- LiveKit client SDK and React components: https://docs.livekit.io
- LiveKit server API (Python tokens): https://docs.livekit.io
- Sarvam API (STT, translate, TTS, language codes): https://docs.sarvam.ai
- MediaPipe Hand Landmarker (Web): https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker
- ISLRTC (learning the signs): https://islrtc.nic.in
