# CivicSetu — Community-Verified Civic Accountability Platform

**Team:** Logic.Scripter  
**Hackathon:** HackFusion 4.0  
**Deployment Target:** Nanded Municipal Corporation (16 Talukas · 20 Wards · 28 Departments · 50 Official Categories)

---

## 1. Project Introduction

**CivicSetu** is a full-stack, security-hardened, voice-first civic grievance redressal and public accountability platform built for citizens, field officers, and municipal administrators.

Instead of leaving complaints lost in spreadsheets or unverified closures, CivicSetu combines:
- **Real Backend Routing** across 28 government departments and 50 authoritative complaint categories with workload-balanced, ward-first officer assignment.
- **Voice-First Multilingual AI Assistant** (Marathi, Hindi, English) powered by real Gemini function calling, dual-engine STT/TTS, and an **End Conversation** control.
- **AI-Assisted Evidence Verification** (Gemini Vision relevance checking + SHA-256 reuse, GPS, and timestamp checks) — always referring uncertain/flagged evidence to human reviewers.
- **Privacy-Safe City-Wide Civic Map** (CARTO / OSM / Esri Leaflet map with generalized ~110 m coordinates and zero PII) strictly separated from private **Personal Complaint Tracking**.
- **All 7 HackFusion 4.0 Extensions** implemented on Node.js/Express and Supabase PostgreSQL.

---

## 2. Key Features

| Module | Highlights |
|---|---|
| **Citizen Portal** | Supabase Email OTP login, Change Login Email, voice/text grievance filing, saved offline drafts & auto-retry queue, personal complaint tracking, dispute/reopening, Notifications, Neighborhood Pulse |
| **Voice Assistant** | Natural Gemini function-calling agent (17 allowlisted tools), Marathi/Hindi/English, barge-in interruption, consistent voice identity, End Conversation button with draft warning |
| **Automated Routing** | 28 departments (`D001`–`D028`), 50 complaint categories (`C001`–`C050`), ward-first + lowest-workload officer assignment, Cases A–F error handling |
| **City-Wide Civic Map** | Public complaints from all citizens across all wards, generalized GPS (~110 m), status/category/ward filters, heatmap, zero PII |
| **AI Image Verification** | Real Gemini Vision (`gemini-3.1-flash-lite` + fallback `gemini-3.5-flash-lite`) checks citizen evidence & officer resolution proof; magic-byte check + SHA-256 reuse cache |
| **Officer Workspace** | Scoped strictly to officer's department AND account, Accept/Start/Upload Proof, Evidence verification feedback, Request More Info to silent citizens |
| **Commissioner Dashboard** | Live policy manager (V1–V4), multi-dept workflows & loop monitor, routing/officer console, Evidence human review, Recurring Hotspots, L1–L4 Escalation monitor + Simulated Clock |
| **Security & RLS** | 48/48 Supabase tables RLS-enabled, CSP + Permissions-Policy + X-Frame-Options, WAF, `scrypt` + `timingSafeEqual`, per-account lockout, HMAC audit chain, prompt-injection isolation |

---

## 3. All 7 HackFusion 4.0 Extensions Implemented

1. **Extension 01 — Live Policy & Schema Changes** (`009_live_policy_engine.sql`, `policyEngine.js`, `routes/policy.js`)
2. **Extension 02 — Adversarial Inputs & Prompt Injection** (`011_adversarial_security.sql`, `promptGuard.js`, `routes/securityAudit.js`)
3. **Extension 03 — Department Dependencies & Hand-Off Loops** (`012_department_dependencies.sql`, `workflowEngine.js`, `routes/workflows.js`)
4. **Extension 04 — Field Verification & Anti-Spoofing** (`018_extensions_04_05_06_07.sql`, `evidenceVerifier.js`, `imageRelevanceAI.js`, `routes/evidence.js`)
5. **Extension 05 — Silent Citizens & Poor Connectivity** (`offlineSyncService.js`, `routes/offline.js`, `extensions-citizen.js`)
6. **Extension 06 — Recurring Hotspots & Possible Root Causes** (`hotspotEngine.js`, `routes/hotspots.js`, `extensions-admin.js`)
7. **Extension 07 — Reopening & Escalating Missed Deadlines (L1–L4 + Simulated Clock)** (`escalationService.js`, `routes/escalation.js`)

---

## 4. Technology Stack

- **Frontend:** HTML5, Tailwind CSS, Vanilla JavaScript, Chart.js, Leaflet.js, Lucide Icons, Supabase JS Client
- **Backend:** Node.js (`>= 18`), Express 4.19, `pg` 8.12, `dotenv` 16.4 (0 `npm audit` vulnerabilities)
- **Database & Auth:** Supabase PostgreSQL (19 additive SQL migrations, 48 tables with RLS enabled) + Supabase Email OTP Auth
- **AI Services:** Google Gemini (`gemini-3.1-flash-lite` / `gemini-3.5-flash-lite` for Agent, STT & Vision; `gemini-3.8-flash-lite-tts` / `gemini-3.8-flash-tts` for TTS)
- **Maps:** Leaflet 1.9.4 + CARTO Voyager / OpenStreetMap / Esri World Imagery fallbacks
- **Deployment:** GitHub + Render Web Service (`render.yaml`)

---

## 5. Folder Structure

```text
Logic.Scripter/
├── 01_Source_Code/
│   ├── Frontend/        # Citizen portal, Officer & Commissioner dashboards, JS, CSS
│   ├── Backend/         # Express API server, services, routes, tests, package.json, .env.example
│   ├── Database/        # schema.sql + migrations 001..019 (strictly additive, zero DROP TABLE)
│   └── Other_Files/     # V1-V4 policy snapshot CSVs, render.yaml, docs, .gitignore
├── 02_Documentation/
│   ├── README.md
│   ├── Project_Overview.pdf
│   └── Architecture_Diagram.png
├── 03_Demo/
│   └── Screenshots/     # Real captured login screenshot + signup reference screens
├── 04_Test_Cases/
│   ├── Test_Cases.pdf
│   └── Sample_Test_Data/ # Authoritative 28-dept & 50-category CSVs + V4 sample rules
├── 05_Presentation/
│   └── Project_Presentation.pptx
└── 06_Setup_Instructions/
    ├── Installation_Guide.md
    ├── Requirements.txt
    └── Environment_Configuration.md
```

---

## 6. Quick Start

See [Installation_Guide.md](../06_Setup_Instructions/Installation_Guide.md) and [Environment_Configuration.md](../06_Setup_Instructions/Environment_Configuration.md).

```powershell
cd 01_Source_Code/Backend
npm install
copy .env.example .env   # Fill in your own Supabase & Gemini keys
npm run init-db          # Applies schema + migrations 001..019
npm start                # Starts on http://localhost:3000
```

> **Note:** This submission package contains **no `.env` file, no API keys, no passwords, and no service-role keys**. Provide your own credentials via `.env` (local) or Render Environment Variables (production).
