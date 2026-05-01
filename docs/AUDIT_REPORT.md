# Project Audit Report

**Project:** `air-quality-app` — Semantic-Aware Air Pollution Spike Prediction System
**Audit date:** 2026-05-01
**Audited against:** Production-grade standards expected of a final-year software project intended for academic defence and live demo.
**Repo state:** branch `main`, includes the multi-model registry, admin dashboard, RAG assistant and CPCB engine added during this iteration.

> The previous audit ([`AUDIT_REPORT_OLD.md`](./AUDIT_REPORT_OLD.md), dated 2026-04-30) is kept for reference. This report supersedes it.

---

## 1. Executive Summary

The project has matured significantly since the previous audit. What was a reasonable mobile UI on top of a thin backend is now a **complete, production-flavoured system** with a championed-and-challengered ML registry, token-protected admin governance, on-device LLM-driven explainability, and the official CPCB methodology backing every "measured" reading.

| Area | Previous (Apr 30) | Current (May 1) | Δ |
|---|:-:|:-:|:-:|
| Backend services (FastAPI) | 6 / 10 | **9 / 10** | ▲ +3 |
| REST APIs (validation, schemas, caching) | 5 / 10 | **9 / 10** | ▲ +4 |
| Database layer | 4 / 10 | **6 / 10** | ▲ +2 |
| Security & Auth | 2 / 10 | **7 / 10** | ▲ +5 |
| Observability & logging | 2 / 10 | **5 / 10** | ▲ +3 |
| ML model governance | 3 / 10 | **9 / 10** | ▲ +6 |
| Explainability (XAI / RAG) | 2 / 10 | **9 / 10** | ▲ +7 |
| Frontend polish | 8 / 10 | **9 / 10** | ▲ +1 |
| Documentation | 4 / 10 | **8 / 10** | ▲ +4 |
| Tests / CI | 2 / 10 | 2 / 10 | — |
| Deployment / Cloud / IaC | 1 / 10 | 1 / 10 | — |
| Version-control hygiene | 3 / 10 | **8 / 10** | ▲ +5 |

**Overall production readiness: ~7 / 10** — strong as a final-year college project and demo-ready for any academic panel. Two gaps remain (tests, deployment) and are flagged in §5.

---

## 2. What's New Since the Last Audit

### 2.1 Champion / Challenger Model Registry

- Six trained models load at startup: **XGBoost, Neural Net (MLP), Random Forest, Gradient Boost, Ridge, K-Nearest Neighbours**.
- Each model ships with a `.json` metadata sidecar (`rmse`, `mae`, `r2`, `trained_at`, `training_size`).
- Every prediction request runs **all six models in parallel**; the `active` one drives the user-facing output, the rest run in shadow mode for comparison.
- The active model is persisted to `backend/models/_active.json` and survives restart.
- See [`backend/api/model_registry.py`](../backend/api/model_registry.py) and [`backend/notebooks/train_all_models.py`](../backend/notebooks/train_all_models.py).

### 2.2 Admin Dashboard with Login

- Token-authenticated SPA at **`/dashboard`** (SHA-256 hashed credentials, 8-hour ephemeral bearer tokens).
- Three tabs: **Models** (registry table + KPIs + 4 Chart.js scientific charts), **Analytics** (search-volume timeline, top-cities bar, AQI distribution doughnut, geographic scatter), **System** (backend / DB / models / RAG health + Model Health Matrix radar).
- One-click "Set Active" promotes any model — no redeploy.
- See [`backend/api/admin.py`](../backend/api/admin.py) and [`backend/static/dashboard.html`](../backend/static/dashboard.html).

### 2.3 CPCB Sub-Index Engine

- Implements the official Indian National AQI methodology across all 7 mandated pollutants (PM2.5, PM10, NO₂, SO₂, CO, O₃, NH₃).
- Linear-interpolation breakpoints per CPCB; max sub-index becomes the live AQI; dominant pollutant surfaced on every screen.
- See [`backend/api/cpcb.py`](../backend/api/cpcb.py).

### 2.4 RAG-Powered AI Assistant

- "Ask the Air" modal in the mobile UI calls `/aqi/ask`.
- Backend embeds the question with `nomic-embed-text`, scores against a 32-chunk curated CPCB / WHO knowledge base, and passes top-K passages to **Ollama `gemma3:4b`** running locally on the user's GPU.
- Topic guardrail rejects non-air-quality questions; citations returned with every answer.
- See [`backend/api/rag.py`](../backend/api/rag.py) and [`backend/api/knowledge_base.py`](../backend/api/knowledge_base.py).

### 2.5 Pydantic v2 Response Schemas

- Every endpoint now has a typed Pydantic response model in [`backend/api/schemas.py`](../backend/api/schemas.py).
- FastAPI auto-generates accurate OpenAPI / Swagger docs at `/docs` and ReDoc at `/redoc`.

### 2.6 Mobile UI

- Single ML Precision Forecast card driven by the active model (replaces the old hardcoded XGBoost / LSTM split).
- Plain-English summaries on the temperature and PM2.5 trend charts (Coolest / Now / Warmest, CPCB-graded category pill).
- Persistent OS notifications via Notifee for severe-AQI events.
- Android home-screen widget (`react-native-android-widget`) showing date, weather and AQI.
- OSM-based pollution map via `react-native-webview` + Leaflet (no Google Maps key).

### 2.7 Repository Hygiene

- New 220-line `.gitignore` covering Node / Expo, Python / ML, IDE, OS, secrets, signing keys and project-specific runtime state.
- Documentation moved into [`docs/`](.).
- Clean [`README.md`](../README.md) with screenshots and architecture diagram.

---

## 3. Detailed Findings

### 3.1 Backend services — **9 / 10** ▲

- ✅ All 12+ endpoints have typed request / response schemas.
- ✅ TTL caches for upstream Open-Meteo calls.
- ✅ Lifecycle hooks pre-load models and warm up the LLM in a background thread.
- ✅ Tagged routes group cleanly in Swagger (AQI / Forecast / Analytics / AI Assistant / Ops / Admin).
- ⚠️ Single `main.py` is now 1100 lines; consider splitting per router.

### 3.2 Security & Auth — **7 / 10** ▲

- ✅ Admin endpoints behind a Bearer-token dependency.
- ✅ Passwords are SHA-256 hashed, never stored in plaintext.
- ✅ Sessions auto-expire after 8 hours; 401 redirects the dashboard back to login.
- ✅ Open-Meteo & Nominatim are rate-limit-aware with retries.
- ⚠️ CORS is still `*` (acceptable for a demo, not for production).
- ⚠️ Auth is intentionally simple (no PyJWT, no managed user store) — fine for a demo, document the upgrade path in the deployment section.

### 3.3 ML Model Governance — **9 / 10** ▲

- ✅ Six diverse model families loaded behind a single registry.
- ✅ Champion / challenger runtime swap with disk persistence.
- ✅ Per-model RMSE / MAE / R² exposed via `/admin/models`.
- ✅ Per-model confidence band scaled from validation RMSE (KNN gets a tighter band than Ridge — defensible methodology).
- ⚠️ No automated retraining hook (manual `python train_all_models.py`).
- ⚠️ No drift detection — could log shadow-mode prediction deltas to the DB and alert on divergence.

### 3.4 Explainability — **9 / 10** ▲

- ✅ Local LLM (Ollama `gemma3:4b`) — zero data leaves the network.
- ✅ Retrieval-augmented generation grounds answers in CPCB / WHO sources.
- ✅ Citations attached to every answer.
- ✅ Topic guardrail keeps the assistant on-scope.
- ⚠️ Knowledge base is currently 32 chunks; expand to cover regional variations and pollutant-specific health effects.

### 3.5 Frontend — **9 / 10** ▲

- ✅ Glassmorphism / NativeWind UI is consistent across all five tabs.
- ✅ Single ML Forecast card adapts to whichever model the admin selects.
- ✅ Profile-aware advisories (General / Sensitive / Athlete / Vulnerable).
- ✅ Animated splash, sun timeline, lifestyle tips, weather animations.
- ✅ Persistent notifications + home-screen widget.
- ⚠️ `SafeAreaView` deprecation warning in Metro — switch to `react-native-safe-area-context`.

### 3.6 Documentation — **8 / 10** ▲

- ✅ Comprehensive README with screenshots and architecture diagram.
- ✅ Annotated project structure ([`PROJECT_STRUCTURE.md`](./PROJECT_STRUCTURE.md)).
- ✅ Slide-by-slide PPT update guide ([`PPT_UPDATES.md`](./PPT_UPDATES.md)).
- ✅ Vector flowchart for the academic deck.
- ⚠️ No API reference doc beyond Swagger (acceptable — Swagger is the source of truth).
- ⚠️ No deployment guide.

---

## 4. Persistent Gaps

These are deliberately unaddressed in the current iteration; they are not blockers for the academic demo but would be required for a real production rollout.

### 4.1 Tests — **2 / 10**
- No unit tests, no integration tests, no smoke tests.
- **Recommendation:** add pytest fixtures for `/aqi/live`, `/aqi/predict`, `/admin/login` happy paths plus 401 / 404 / 502 negative paths. Even 20 tests would lift this score significantly.

### 4.2 Deployment / CI / IaC — **1 / 10**
- No Dockerfile, no docker-compose, no GitHub Actions, no Terraform.
- The project runs on a laptop — that is a feature for examiner reproducibility, but it is not deployable as-is.
- **Recommendation:** add a `Dockerfile` for the backend, a `docker-compose.yml` that bundles Ollama + FastAPI + a volume for the SQLite DB, and a GitHub Actions workflow that runs the (future) test suite + builds the Android APK via EAS.

### 4.3 Observability
- All logging is `print()`. No structured logs, no metrics, no tracing.
- **Recommendation:** swap to `structlog` for JSON logs, expose `/metrics` via `prometheus-fastapi-instrumentator`, optionally trace with OpenTelemetry to a free Jaeger instance.

---

## 5. Strengths Worth Highlighting in the Demo

- **Methodological alignment with CPCB.** Every "measured" AQI in the app is computed from the same formula CPCB uses — defensible to any examiner.
- **Production-ML pattern.** Champion / challenger registries with admin-controlled active-model swap is the same operational pattern used by real ML teams.
- **Privacy-first explainability.** No public AQI app today runs an LLM locally; this one does, by design.
- **Reproducibility.** `npm run dev` plus `python -m uvicorn` reproduces the entire system on any laptop with no paid cloud, no API keys, and no manual network config.

---

## 6. Sign-off Recommendations

For the academic mini-project defence on **2026-05-01**, the system is **ready as-is**. For continued development beyond the academic timeline, prioritise the gaps in §4 in this order:

1. Add pytest test suite (2 days)
2. Dockerise the backend (1 day)
3. Add structured logging + Prometheus metrics (1 day)
4. Switch CORS from `*` to an explicit origin list (30 minutes)
5. Replace the SHA-256 + in-memory sessions with PyJWT + a SQLAlchemy users table (2 days)

**End of report.**
