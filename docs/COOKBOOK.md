# 🧑‍🍳 Cookbook — Air Quality App

> **Audience:** a brand-new team member who has just cloned the repo and wants to run everything end-to-end on their own Windows laptop, with their own phone, in under an hour.
>
> Read top-to-bottom the first time. After that, **§4 (Daily Dev Loop)** is all you need.

---

## Table of Contents

1. [Quick Start (TL;DR — 5 min)](#1-quick-start-tldr--5-min)
2. [Prerequisites — install these once](#2-prerequisites--install-these-once)
3. [First-time setup](#3-first-time-setup)
4. [Daily dev loop](#4-daily-dev-loop)
5. [Admin dashboard](#5-admin-dashboard)
6. [ML model training](#6-ml-model-training)
7. [AI assistant (Ollama + RAG)](#7-ai-assistant-ollama--rag)
8. [Phone setup (USB debug + ADB)](#8-phone-setup-usb-debug--adb)
9. [Common errors & fixes](#9-common-errors--fixes)
10. [Where to find what](#10-where-to-find-what)
11. [Glossary](#11-glossary)

---

## 1. Quick Start (TL;DR — 5 min)

If everything is already installed and you just want to run today:

```powershell
# Terminal 1 — backend
cd backend
.venv\Scripts\activate
python -m uvicorn api.main:app --host 0.0.0.0 --port 8001

# Terminal 2 — mobile (with phone plugged in over USB)
npm run dev
```

That's it. The Expo build will open on your phone automatically.

**Admin dashboard:** [http://localhost:8001/dashboard](http://localhost:8001/dashboard) — login `admin` / `admin123`.

---

## 2. Prerequisites — install these once

| Tool | Version | Why | Install |
|---|---|---|---|
| **Node.js** | 18 LTS or newer | JS runtime for Expo / Metro | [nodejs.org](https://nodejs.org) |
| **Python** | 3.12+ | Backend + ML | [python.org](https://www.python.org/downloads/) — **tick "Add to PATH"** |
| **Git** | any recent | Cloning + version control | [git-scm.com](https://git-scm.com/) |
| **Android Studio** | latest | Provides ADB + Android SDK | [developer.android.com/studio](https://developer.android.com/studio) |
| **Java JDK** | 17 | Required by Android Studio | Bundled with Android Studio |
| **Ollama** | latest | Runs the local LLM | [ollama.com/download](https://ollama.com/download) |
| **VS Code** *(recommended)* | latest | IDE | [code.visualstudio.com](https://code.visualstudio.com) |
| **Android phone** | Android 10+ | Real device for the dev build | — |

### One-time post-install verification

Open PowerShell and check each one returns a version:

```powershell
node --version          # v18.x or higher
npm --version           # 10.x or higher
python --version        # 3.12.x or higher
git --version           # any
adb --version           # Android Debug Bridge version 1.0.x
ollama --version        # 0.x.y
```

If `adb` is "not recognized," add Android Studio's `platform-tools` to PATH:

```
C:\Users\<YOU>\AppData\Local\Android\Sdk\platform-tools
```

---

## 3. First-time setup

### 3.1 Clone & install JS deps

```powershell
git clone https://github.com/YOUR_USERNAME/air-quality-app.git
cd air-quality-app
npm install
```

Expect ~3-5 minutes. Ignore deprecation warnings.

### 3.2 Backend Python environment

```powershell
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install --upgrade pip
pip install -r requirements.txt

# Add the runtime deps that aren't pinned in requirements.txt yet:
pip install pydantic sqlalchemy httpx cachetools

cd ..
```

**Verify it imports cleanly:**

```powershell
cd backend
.venv\Scripts\activate
python -c "from api import main; print('OK')"
```

You should see `Models loaded successfully` and `OK`.

### 3.3 Pull the local LLM (only if you want the AI assistant)

```powershell
ollama pull gemma3:4b           # ~3 GB — needs 4 GB VRAM ideally
ollama pull nomic-embed-text    # ~280 MB
```

Test:

```powershell
ollama run gemma3:4b "Say hi in 3 words"
```

If this prints something coherent in <30 s, you're set. Type `/bye` to exit.

> ⚠️ **No GPU?** It'll still work on CPU but each reply takes ~30-50 s instead of ~5-8 s. Acceptable for development.

### 3.4 Build the dev client onto your phone

This installs the custom Expo dev build (with widget + notification permissions baked in) onto your phone. **Do this once per phone**, not per session.

1. Plug your phone in over USB.
2. Accept "Allow USB debugging" on the phone (see [§8](#8-phone-setup-usb-debug--adb)).
3. Run:

```powershell
npx expo run:android
```

This takes ~5-10 minutes the first time (downloads Android SDK pieces, builds the APK, installs it). When it finishes, the app icon labelled "**Air Quality**" will appear on your phone.

> ⚠️ If you skip this step and try `npm run dev` directly, the dev launcher will fail because the phone has no client to connect to.

---

## 4. Daily dev loop

After the first-time setup is done, this is your loop every day.

### 4.1 Start the backend

```powershell
cd backend
.venv\Scripts\activate
python -m uvicorn api.main:app --host 0.0.0.0 --port 8001 --reload
```

Wait for `[Ollama] warmup thread started` and `Application startup complete`.

**Sanity check:** open [http://localhost:8001/healthz](http://localhost:8001/healthz) — should return `{"status":"ok",...}`.

### 4.2 Start the mobile app

In a **second** terminal:

```powershell
cd <project-root>
npm run dev
```

The launcher does four things automatically:
1. Detects your laptop's LAN IP (e.g. `10.146.81.33`)
2. Rewrites `FALLBACK_IP` in [`constants/API.ts`](../constants/API.ts) so the phone can reach the backend
3. Pushes the Metro URL to your phone over ADB (no QR code)
4. Starts Metro in dev-client mode

The app opens on your phone within ~10 seconds.

### 4.3 Edit & hot-reload

- **JS/TSX changes** → Metro hot-reloads instantly. Save the file, see it on the phone.
- **Backend Python changes** → Uvicorn `--reload` restarts automatically.
- **`app.json`, `metro.config.js`, native deps** → run `npx expo run:android` again to rebuild.
- **New native package** → run `npx expo install <pkg>` then `npx expo run:android`.

### 4.4 Stop everything cleanly

`Ctrl+C` in both terminals. The backend may take a few seconds to shut down (it kills the Ollama warmup thread).

---

## 5. Admin dashboard

A token-protected single-page app for ML model governance + analytics.

**URL:** [http://localhost:8001/dashboard](http://localhost:8001/dashboard)
**Default credentials:** `admin` / `admin123`

### 5.1 Override the credentials

```powershell
$env:ADMIN_USER = "yourname"
$env:ADMIN_PASS = "your-strong-password"
python -m uvicorn api.main:app --host 0.0.0.0 --port 8001
```

### 5.2 What you can do from the dashboard

| Tab | What you can do |
|---|---|
| **Models** | See RMSE / MAE / R² of all 6 models, click **"Inspect →"** to open the white-box drawer (hyperparameters, prediction-vs-actual scatter, confusion matrix heatmap, per-category accuracy, feature importance, "Why this model" narrative). Click **"Set Active"** to promote any model — change is persisted to disk and survives restart. |
| **Comparison verdict** *(bottom of Models tab)* | Plain-English winner/loser ranking grounded in actual metrics — "KNN beats Random Forest by 1.4% RMSE because instance-based methods exploit local smoothness" — with a horizontal-bar ranking chart. |
| **Analytics** | Total / 24h search counts, top cities, AQI category distribution, geographic scatter |
| **System** | Backend health, DB status, models loaded, RAG index status, session TTL |

The active model immediately drives the **ML Precision Forecast (24H)** card on the home screen — switch from XGBoost to KNN and you'll see the predicted AQI, model name pill, family, ± band, and RMSE all change on the next refresh.

> ⚠️ **The Inspect drawer is empty until you run `python notebooks/compute_model_extras.py` once** — see [§6.3](#63-refresh-the-dashboards-inspect-data).

---

## 6. ML model training

### 6.1 When to retrain

- After updating `data/historical_aqi_weather.csv`
- After tweaking hyperparameters in `notebooks/train_all_models.py`
- Never as part of CI — it takes ~3-5 minutes

### 6.2 Train all six models

```powershell
cd backend
.venv\Scripts\activate
python notebooks/train_all_models.py
```

You'll see output like:

```
Loading dataset…
Dataset ready: 51000 rows

[1/6] XGBoost (gradient boosting, native)
  -> RMSE 20.57  MAE 13.74  R2 0.837

[2/6] Neural Net (MLP, 64-32, scaled)
  -> RMSE 21.25  MAE 14.48  R2 0.826

...

[OK] All models saved to backend/models/
```

Each model writes two files:
- `<id>.joblib` — the fitted estimator
- `<id>.json` — metadata (`rmse`, `mae`, `r2`, `trained_at`, `training_size`, `family`)

After training, **restart the backend** so the registry picks up the new artefacts.

### 6.3 Refresh the dashboard's "Inspect" data

The Models tab in the admin dashboard has an **Inspect →** button per model that opens a drawer with hyperparameters, prediction-vs-actual scatter, confusion matrix heatmap, per-AQI-category accuracy, feature importance, and a white-box "Why this model" explanation. Those need a one-time enrichment step:

```powershell
cd backend
.venv\Scripts\activate
python notebooks/compute_model_extras.py
```

Output:
```
[extras] processing xgboost ...
[extras]   -> wrote xgboost_extras.json (17.8 KB)
[extras] processing knn ...
[extras]   -> wrote knn_extras.json (16.4 KB)
...
[extras] done.
```

This loads each `.joblib`, runs it on the test split, computes everything the dashboard needs, and writes `<id>_extras.json` next to each model file. Re-run it whenever you retrain.

### 6.4 Adding a new model

1. Add a training block in `notebooks/train_all_models.py` (copy any existing one, change the estimator).
2. Save the joblib with a unique filename, e.g. `models/lightgbm_aqi.joblib`.
3. Save the JSON sidecar via `save_meta(...)`.
4. Add the new model id to `MODEL_FILES` in [`backend/api/model_registry.py`](../backend/api/model_registry.py):
   ```python
   "lightgbm": ("lightgbm_aqi.joblib", False),  # False = no scaler
   ```
5. Restart the backend → the dashboard immediately shows the new model with a "Set Active" button.

---

## 7. AI assistant (Ollama + RAG)

The "Ask the Air" modal in the mobile app calls `/aqi/ask`. The backend embeds the question with `nomic-embed-text`, scores it against a 32-chunk CPCB knowledge base, and passes the top-K passages to `gemma3:4b`.

### 7.1 Confirm Ollama is reachable

```powershell
curl http://localhost:11434/api/tags
```

Should return JSON listing your installed models. If you get a connection error, Ollama isn't running — start the Ollama desktop app or run `ollama serve` in a separate terminal.

### 7.2 Add to the knowledge base

Edit [`backend/api/knowledge_base.py`](../backend/api/knowledge_base.py) and append entries to the list. Format:

```python
{
    "id": "cpcb-pm25-24h-2024",
    "title": "PM2.5 24-hour CPCB breakpoints",
    "source": "CPCB NAQI 2014 (revised 2024)",
    "text": "PM2.5 24-hour averages map to..."
}
```

After editing, **delete `backend/api/_kb_embeddings.json`** so the cache regenerates on next backend start.

### 7.3 Speed it up

Cold start ~30-50 s on CPU, ~5-8 s on a single GPU (RTX 3050 or better). The backend warms up Ollama on startup in a background thread, so the first user question doesn't pay the cold cost.

---

## 8. Phone setup (USB debug + ADB)

### 8.1 Enable Developer Options

1. **Settings → About phone → tap "Build number" 7 times** → "You are now a developer"
2. **Settings → System → Developer options → enable USB debugging**
3. Plug into the laptop via USB
4. The phone will pop up "Allow USB debugging?" — **tick "Always allow from this computer" and tap OK**

### 8.2 Verify with ADB

```powershell
adb devices
```

Expected:
```
List of devices attached
SK49TGGEGYGQKVBU    device
```

If you see `unauthorized` instead of `device`, repeat step 4.

### 8.3 Common phone gotchas

- **Phone screen goes off → ADB drops the connection.** Re-tap "Allow" or unlock the screen.
- **MIUI / ColorOS / OxygenOS phones** require an *additional* "Install via USB" toggle inside Developer Options. Without it, `expo run:android` fails silently.
- **Cable matters.** Some USB-C cables are charging-only and can't carry data. If `adb devices` is empty, swap the cable.

---

## 9. Common errors & fixes

The hard-won list. If you hit something not in here, add it.

### 9.1 `ERROR: SyntaxError: Unexpected token, expected ","`

Babel choked on JSX. Usually caused by:
- IIFE inside JSX: `{cond && (() => { return <View/> })()}` — refactor the computation to a variable above the JSX block, or wrap the IIFE inside a child `{}` only.
- `// comments` between JSX attributes — convert to `{/* */}` or move them outside the tag.

Fix is always in the file the error names — open it, jump to the line and column, and look just *before* the reported position.

### 9.2 `Not Found` on the dashboard login

The backend you're hitting doesn't have the admin router mounted yet. **Restart the backend.** Hot-reload doesn't always pick up new routes added to `main.py`.

### 9.3 `No phone detected via USB.` from `npm run dev`

- Phone unplugged → plug it in
- Cable is charge-only → swap it
- USB debugging not authorised → run `adb devices`, expect `device` not `unauthorized`
- Phone screen locked → unlock it and re-tap the dialogue

### 9.4 `No apps connected` after Metro starts

The dev build isn't installed on your phone. Run:

```powershell
npx expo run:android
```

once. After that, `npm run dev` will keep working.

### 9.5 `OSError: no library called "cairo-2" was found`

You're trying to render an SVG to PNG via `cairosvg` and Cairo isn't installed on Windows. **Use MS Edge headless instead:**

```powershell
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" `
  --headless=new --disable-gpu `
  --user-data-dir=C:\Temp\edge-render `
  --screenshot=C:\Temp\out.png `
  --window-size=1280,1720 --hide-scrollbars `
  "file:///C:/full/path/to/file.svg"
```

Then copy the PNG out of `C:\Temp\` (Chrome / Edge can't write into OneDrive folders due to sandbox restrictions).

### 9.6 `Models loaded successfully` but predictions all return 0

The trained `.joblib` files are missing or corrupted. Re-run training:

```powershell
cd backend && .venv\Scripts\activate && python notebooks/train_all_models.py
```

### 9.7 Ollama replies are nonsense / extremely slow

- Wrong model loaded — confirm: `ollama list` should show `gemma3:4b`
- GPU not detected — `nvidia-smi` should show your card. If it says "device error" or Code 43, reboot Windows (clears the GPU driver state).
- CPU mode — expected; budget ~30 s per reply.

### 9.8 `git push` rejects because of large files

Your runtime SQLite DB or cache files got staged. Run:

```powershell
git rm --cached air_quality.db backend/air_quality.db backend/models/_active.json backend/api/_kb_embeddings.json
git commit -m "stop tracking runtime files"
```

The current [`.gitignore`](../.gitignore) already excludes them — this only happens for files committed before the gitignore was added.

### 9.9 `SafeAreaView has been deprecated` warning

Cosmetic; won't break anything. To silence:

```tsx
import { SafeAreaView } from 'react-native-safe-area-context'
```

(currently it imports from `react-native` directly in some files).

### 9.10 Backend hot-reload picks up file changes but ignores new routes

`uvicorn --reload` watches Python files but if a brand-new endpoint isn't getting registered, kill the process (`Ctrl+C`) and start it again from scratch. `--reload` is unreliable for module-level changes.

---

## 10. Where to find what

| Looking for… | Path |
|---|---|
| Home screen layout | [`app/(tabs)/index.tsx`](../app/(tabs)/index.tsx) |
| Map tab | [`app/(tabs)/map.tsx`](../app/(tabs)/map.tsx) |
| Ranking tab | [`app/(tabs)/ranking.tsx`](../app/(tabs)/ranking.tsx) |
| Profile / health profile | [`app/(tabs)/profile.tsx`](../app/(tabs)/profile.tsx) |
| AI assistant component | [`components/AskTheAir.tsx`](../components/AskTheAir.tsx) |
| Home-screen widget | [`widgets/`](../widgets/) |
| API base URL (auto-rewritten) | [`constants/API.ts`](../constants/API.ts) |
| All HTTP routes | [`backend/api/main.py`](../backend/api/main.py) |
| Admin login + dashboard endpoints | [`backend/api/admin.py`](../backend/api/admin.py) |
| Model registry (load / swap / predict) | [`backend/api/model_registry.py`](../backend/api/model_registry.py) |
| CPCB sub-index calculation | [`backend/api/cpcb.py`](../backend/api/cpcb.py) |
| RAG (embedding + retrieval + Ollama call) | [`backend/api/rag.py`](../backend/api/rag.py) |
| Curated knowledge base | [`backend/api/knowledge_base.py`](../backend/api/knowledge_base.py) |
| Pydantic response schemas | [`backend/api/schemas.py`](../backend/api/schemas.py) |
| Database ORM | [`backend/api/db.py`](../backend/api/db.py) |
| Admin dashboard HTML+JS | [`backend/static/dashboard.html`](../backend/static/dashboard.html) |
| Trained models + metadata | [`backend/models/`](../backend/models/) |
| Training script | [`backend/notebooks/train_all_models.py`](../backend/notebooks/train_all_models.py) |
| Historical training data | [`backend/data/historical_aqi_weather.csv`](../backend/data/) |
| One-command dev launcher | [`scripts/dev-up.ps1`](../scripts/dev-up.ps1) |

---

## 11. Glossary

| Term | Meaning |
|---|---|
| **AQI** | Air Quality Index — a single number summarising air pollution |
| **CPCB** | Central Pollution Control Board (India) — defines the official Indian AQI methodology |
| **NAQI** | National Air Quality Index — CPCB's branded AQI |
| **Sub-index** | Pollutant-specific AQI value before being combined into the final AQI |
| **Dominant pollutant** | The pollutant whose sub-index is the maximum, hence drives the final AQI |
| **Champion / Challenger** | ML pattern: one model is "active" (champion) while others run in shadow mode (challengers) for comparison |
| **RMSE / MAE / R²** | Regression metrics — Root Mean Square Error, Mean Absolute Error, coefficient of determination |
| **Ollama** | Runtime that serves local LLMs (no cloud, no API key) |
| **RAG** | Retrieval-Augmented Generation — pull relevant docs first, then ask the LLM |
| **Expo dev build** | A custom version of the Expo Go app that includes your native modules (Notifee, widget, etc.) |
| **Metro** | The JS bundler used by React Native |
| **ADB** | Android Debug Bridge — CLI to talk to a connected Android phone |
| **NativeWind** | Tailwind CSS for React Native |

---

**Last updated:** 2026-05-01 · For changes, edit this file directly and commit.
