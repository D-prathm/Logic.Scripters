# CivicSetu — Installation & Running Guide

## Prerequisites
- **Node.js** `>= 18.0.0` (verified on Node `v26.15.1`)
- **npm** `>= 9.0.0`
- A **Supabase** project (PostgreSQL database + Email OTP Auth enabled)
- *(Optional for live AI voice & vision)* A **Google Gemini API key**
- *(Optional for sharper CARTO tiles)* A **CARTO API key** (domain-restricted; OSM & Esri fallbacks need no key)

---

## 1. Install Backend Dependencies

```powershell
cd Logic.Scripter/01_Source_Code/Backend
npm install
```

No separate frontend build step is required — the Express backend serves `01_Source_Code/Frontend/` directly as static files.

---

## 2. Configure Environment Variables

Copy the example file and fill in your credentials (never commit `.env` to GitHub):

```powershell
copy .env.example .env
```

See [Environment_Configuration.md](./Environment_Configuration.md) for every variable description.

Also set your public Supabase URL and anon/publishable key in:
`01_Source_Code/Frontend/js/supabase-config.js`

---

## 3. Set Up the Supabase Database

Run all migrations automatically (strictly additive & idempotent — zero `DROP TABLE` statements):

```powershell
cd Logic.Scripter/01_Source_Code/Backend
npm run init-db
```

This applies `01_Source_Code/Database/schema.sql` followed by `migrations/001_...sql` through `migrations/019_security_rls_hardening.sql`:
- Seeds **28 authoritative government departments (`D001`–`D028`)**
- Seeds **50 authoritative complaint categories (`C001`–`C050`)**
- Seeds **28 duty officers (`AMC-FO-D001`–`D028`)** + **4 legacy officers (`AMC-FO-1001`–`1004`)**
- Enables **Row Level Security (RLS)** on all 48 tables

Verify routing seed integrity anytime:
```powershell
node seed-routing.js
```

Generate fresh random passcodes for the 28 demo duty officers (save the output privately):
```powershell
node set-officer-passcodes.js
```

Generate a salted `scrypt` hash for `AMC-SO-2003` (Municipal Commissioner) or any staff ID:
```powershell
node -e "const {hashPasscode}=require('./security'); console.log(hashPasscode('YOUR_PASSCODE'));"
```

---

## 4. Run Locally

```powershell
cd Logic.Scripter/01_Source_Code/Backend
npm start
```

Open in your browser:
- **Main Citizen Portal & Login:** `http://localhost:3000/`
- **Health Check:** `http://localhost:3000/api/health`
- **Officer Dashboard:** `http://localhost:3000/officer-dashboard.html`
- **Municipal Commissioner Dashboard:** `http://localhost:3000/commissioner-dashboard.html`

---

## 5. Run Automated Verification Tests

```powershell
cd Logic.Scripter/01_Source_Code/Backend
node test/tasks-1-4.test.js
node test/city-map.test.js
node test/security-audit-fixes.test.js
node test/extensions-04-07.test.js
node test/routing.test.js
node test/policy.test.js
node test/prompt-injection.test.js
node test/workflow.test.js
node test/sla.test.js
node test/all-three-extensions.test.js
node test/voice-assistant.test.js
node test/integration.test.js
node test/upgrade.test.js
node test/stage1-stage2.test.js
```

> Mutating database integration tests (`assignment.test.js`, `secure.test.js`, `security.test.js`, `accountability.test.js`) require a **separate disposable PostgreSQL database** via `TEST_DATABASE_URL`. Never run them against production Supabase.

---

## 6. Deploy on Render (via GitHub)

1. Push the source folder (`01_Source_Code/Backend`, `Frontend`, `Database`, `Other_Files/render.yaml`) to your GitHub repository.
2. Create a **Render Web Service** connected to that repository:
   - **Root Directory:** `01_Source_Code/Backend` *(or repo root if using original `CivicSetu_Nanded` layout)*
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
3. Add all required variables in **Render → Environment** (especially `NODE_ENV=production`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `STAFF_PASSCODES`, `COMMISSIONER_CODE`, `SENIOR_CODE`, `EMPLOYEE_CODE`, `GEMINI_API_KEY`, `DATA_KEY`, `AUDIT_KEY`, `URL_SIGNING_KEY`, `DB_CA_CERT`).
4. Verify `https://<your-service>.onrender.com/api/health` returns `{"status":"ok","database":"connected"}`.
