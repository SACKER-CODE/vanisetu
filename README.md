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

API keys live only in `backend/.env` (git-ignored). Never put a secret in frontend code.
