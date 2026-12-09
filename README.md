# Ghar Manager — Personal Household Inventory Web App (Vercel + Google Sheets)

**Ghar Manager** is a voice-first household inventory, expiry, and shopping list web app deployed on **Vercel**, using **Google Sheets** as the database and **Gemini API** (with a built-in Hindi/Hinglish/English rule-based fallback parser) for natural-language voice commands.

Because it is served directly on Vercel's top-level HTTPS domain (not inside a Google Apps Script iframe), **Web Speech Recognition works natively in Chrome on Android and Desktop**.

---

## Architecture

```text
public/                   # Static HTML5 + CSS3 + Vanilla ES6+ frontend (served by Vercel)
├── index.html
├── manifest.json         # PWA manifest for Android "Add to Home screen"
├── css/styles.css        # Apple HIG + Android-first design system (light & dark mode)
└── js/
    ├── apiClient.js      # Fetch client calling /api/auth, /api/inventory, /api/voice
    ├── appState.js       # Client state store & Indian unit/date formatters
    ├── speech.js         # SpeechRecognition lifecycle (10s watchdog, error mapping) + SpeechSynthesis
    ├── voiceAssistant.js # Hindi / English / Hinglish Voice & Text Assistant (11-step flow)
    └── appUI.js          # Dashboard, Inventory, Shopping List, Expiry Tracker, History, Settings, Passcode lock

api/                      # Vercel Serverless Functions (Node.js)
├── auth.js               # Optional household passcode login (HMAC HttpOnly cookie)
├── inventory.js          # CRUD for Products, Inventory, Transactions, ShoppingList, ExpiryBatches, Settings
└── voice.js              # Server-side Gemini + rule fallback command parser & action confirmation

lib/                      # Pure Node.js backend services (zero external npm dependencies)
├── security.js           # Env config, formula-injection sanitization, input validation, HMAC auth, process mutex
├── sheetsClient.js       # Google Service Account JWT + Google Sheets API v4 REST repository
├── productMatcher.js     # Hindi/Hinglish/English alias, synonym & fuzzy catalog matcher
├── ruleParser.js         # Deterministic offline/fallback Hindi/Hinglish/English command parser
├── inventoryService.js   # Business logic & FEFO expiry deduction
└── geminiService.js      # Strict JSON schema Gemini parser + 11-step Confirmation/Clarification flow

vercel.json               # Security headers & Permissions-Policy: microphone=(self)
```

---

## Step-by-Step Vercel + Google Sheets Setup

### 1. Create Your Google Sheet
1. Go to [Google Sheets](https://sheets.google.com) and create a spreadsheet (e.g. **Ghar Manager DB**).
2. Copy the **Spreadsheet ID** from its URL:
   `https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`

### 2. Create a Google Service Account (so Vercel can read/write your Sheet)
1. Open [Google Cloud Console](https://console.cloud.google.com/) → create or select a project.
2. Enable **Google Sheets API** (*APIs & Services → Library → Google Sheets API → Enable*).
3. Go to **IAM & Admin → Service Accounts → Create Service Account** (e.g. `ghar-manager`).
4. Open the service account → **Keys → Add Key → Create new key → JSON** and download the `.json` file (never commit this file to GitHub).
5. Copy:
   - `client_email` → `GOOGLE_SERVICE_ACCOUNT_EMAIL`
   - `private_key` → `GOOGLE_PRIVATE_KEY`
6. **Important:** Open your Google Sheet → click **Share** → paste the `client_email` and give it **Editor** access.

### 3. Deploy to Vercel
1. Push this repository to GitHub (make sure `.env` and key files are ignored via `.gitignore`).
2. Import the repository in [Vercel](https://vercel.com) (Framework Preset: **Other**; Output Directory: `public`).
3. Add these **Environment Variables** in Vercel Project Settings:

| Variable | Required | Value |
| --- | --- | --- |
| `SPREADSHEET_ID` | Yes | Your Google Sheet ID |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Yes | Service account `client_email` |
| `GOOGLE_PRIVATE_KEY` | Yes | Service account `private_key` |
| `GEMINI_API_KEY` | Recommended | Your Google AI Studio Gemini API key |
| `GEMINI_MODEL` | Optional | `gemini-3.8-flash` (default) |
| `APP_PASSCODE` | Recommended | Personal passcode to lock your Vercel web app to your household |

4. Deploy! Open your `https://your-app.vercel.app` URL:
   - All 6 Google Sheet tabs (`Products`, `Inventory`, `StockTransactions`, `ShoppingList`, `ExpiryBatches`, `Settings`) initialize automatically on first load (or from **More → Settings → Verify / Setup Sheets**).
   - Tap **Load Starter Items** on the Home screen to seed 12 common Indian staples, or add your own!
   - On Android Chrome, tap **⋮ → Add to Home screen** for an app-like experience with full working voice recognition.

---

## Local Development & QA Tests

```bash
# Copy .env.example to .env and fill in your credentials, then run:
npm run dev

# Run automated QA test suite:
npm test
```
