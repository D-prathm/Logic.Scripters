# CivicSetu — Environment Configuration Reference

Copy `01_Source_Code/Backend/.env.example` to `.env` for local development, or configure these keys inside **Render → Environment Variables** in production. **Never commit `.env` or real secrets to GitHub.**

---

## 1. Required Core Variables

| Variable | Purpose | Example / Notes |
|---|---|---|
| `PORT` | Express HTTP port | `3000` (Render sets automatically) |
| `DATABASE_URL` | Supabase PostgreSQL Session Pooler URI | `postgresql://postgres.<ref>:<pass>@aws-0-<region>.pooler.supabase.com:5432/postgres` |
| `SUPABASE_URL` | Supabase project HTTPS URL | `https://<project>.supabase.co` |
| `SUPABASE_ANON_KEY` | Supabase public anon/publishable key (used server-side to verify OTP tokens) | Copy from Supabase → Settings → API |
| `STAFF_PASSCODES` | JSON map of hashed `scrypt` passcodes for staff IDs (`AMC-FO-1001`–`1004`, `AMC-SO-2001`–`2003`) | Generate hashes using `security.hashPasscode()` |
| `COMMISSIONER_CODE` | Secret access header (`x-staff-code`) for `/api/users` & commissioner actions | Strong random string |
| `SENIOR_CODE` | Secret access code for senior accountability routes | Strong random string |
| `EMPLOYEE_CODE` | Secret access code for field employee accountability routes | Strong random string |

---

## 2. AI & Voice Assistant Variables (Server-Side Only)

| Variable | Purpose | Default |
|---|---|---|
| `GEMINI_API_KEY` | Google Gemini API key for Voice Agent, STT/TTS, & Vision image verification | *(required for live AI)* |
| `VOICE_AI_MODEL` | Primary conversational Gemini model | `gemini-3.1-flash-lite` |
| `VISION_AI_MODEL` | Vision-capable Gemini model for image relevance verification | `gemini-3.1-flash-lite` |
| `VOICE_TTS_ENABLED` | Toggle server-side Gemini TTS (`false` forces browser TTS) | `true` |
| `VOICE_STT_ENABLED` | Toggle server-side Gemini audio STT | `true` |
| `VOICE_TURNS_PER_MINUTE` | Per-user voice chat rate limit | `40` |
| `VISION_VERIFY_PER_MINUTE` | Per-user image verification rate limit | `15` |

---

## 3. Recommended Production Security Variables

| Variable | Purpose | Default / Behavior if Unset |
|---|---|---|
| `NODE_ENV` | Set to `production` on Render | Enables HSTS (`Strict-Transport-Security`) & keeps `/api/reset` disabled |
| `DATA_KEY` | 64-character hex key for AES-256-GCM encryption of citizen PII (`phone`, `address`) | Passes values through unencrypted if unset |
| `AUDIT_KEY` | Secret key for HMAC-SHA256 tamper-evident audit chain | Uses unkeyed SHA-256 if unset |
| `URL_SIGNING_KEY` | Persistent HMAC key for expiring signed photo URLs (`/api/photos/...`) | Uses ephemeral per-process key if unset |
| `DB_CA_CERT` | Supabase PostgreSQL root CA certificate PEM | Uses `rejectUnauthorized: false` if unset |
| `ADMIN_IPS` | Optional comma-separated IP allowlist for admin gateway | Allows all authenticated IPs if unset |
| `TRUST_PROXY` | Reverse proxy hops (Render uses `1`) | `1` |
| `REQUESTS_PER_MINUTE` | Per-user API request rate limit | `240` |
| `COMPLAINTS_PER_DAY` | Per-citizen daily complaint limit | `20` |
| `ARCHIVE_DAYS` | Days after resolution before archival | `180` |
| `ALLOW_DEMO_RESET` | Explicitly keep unset/`false` in production | Disables `POST /api/reset` |

---

## 4. Map Tile Key Note

Public basemap fallbacks (`tile.openstreetmap.org` and `server.arcgisonline.com`) require **no API key**. If you use a CARTO API key for full-resolution Voyager tiles, configure domain restrictions in your CARTO dashboard so only your deployed origin is allowed. **No CARTO API key is included in this submission ZIP.**
