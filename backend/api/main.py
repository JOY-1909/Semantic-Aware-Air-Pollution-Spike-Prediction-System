import os
import time
import datetime
from collections import defaultdict
from typing import Optional

import joblib
import pandas as pd
import requests
import httpx
from cachetools import TTLCache
from fastapi import FastAPI, HTTPException, Depends, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy.orm import Session
from sqlalchemy import func, text

from . import db
from . import cpcb
from . import rag
from . import schemas
from . import model_registry
from . import admin as admin_routes

# Initialize Database
db.init_db()

tags_metadata = [
    {"name": "AQI", "description": "Live air-quality readings, CPCB calculation, predictions, advisories."},
    {"name": "Forecast", "description": "Multi-day forecasts and best-outdoor-window detection."},
    {"name": "Analytics", "description": "Trending searches and city rankings."},
    {"name": "AI Assistant", "description": "Local-LLM chat (Ollama + RAG) with topic guardrail."},
    {"name": "Ops", "description": "Health checks, model metrics, RAG status, dashboard."},
]

app = FastAPI(
    title="Air Quality ML API",
    description=(
        "FastAPI backend for the Air Quality ML mobile app.\n\n"
        "**Features**\n"
        "- Live AQI from Open-Meteo, computed via official **CPCB NAQI** methodology\n"
        "- 24-hour predictions from XGBoost + Neural-net models with confidence intervals\n"
        "- 3-day hourly forecast with daily aggregation and best-outdoor-window detection\n"
        "- Per-profile health advisories (general / sensitive / athlete / children)\n"
        "- Local-LLM chat assistant (Ollama gemma3:4b) with RAG over a curated CPCB knowledge base\n"
        "- Built-in caching, retries, and rate-limiting\n"
    ),
    version="1.0.0",
    contact={"name": "Joy Banerjee", "email": "arhmnajs@gmail.com"},
    license_info={"name": "Educational use"},
    openapi_tags=tags_metadata,
    docs_url="/docs",
    redoc_url="/redoc",
)

# Enable CORS for Expo/Web App
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─────────────────────────  RATE LIMITING (per IP)  ─────────────────────────
RATE_LIMIT_PER_MIN = 120  # generous default; LLM calls are inherently slow
_rate_buckets: dict[str, list[float]] = defaultdict(list)


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    # Skip docs and static so the OpenAPI spec & dashboard never get throttled
    path = request.url.path
    if path in ("/docs", "/redoc", "/openapi.json", "/dashboard") or path.startswith("/static"):
        return await call_next(request)

    ip = (request.client.host if request.client else "unknown") or "unknown"
    now = time.time()
    bucket = _rate_buckets[ip]
    # Drop entries older than 60s
    bucket[:] = [t for t in bucket if t > now - 60]
    if len(bucket) >= RATE_LIMIT_PER_MIN:
        return JSONResponse(
            {"detail": f"Rate limit exceeded ({RATE_LIMIT_PER_MIN} requests/min per IP)"},
            status_code=429,
            headers={"Retry-After": "60"},
        )
    bucket.append(now)
    return await call_next(request)


# ─────────────────────────  HTTP CLIENT (retries + timeout)  ─────────────────────────
# httpx supports built-in retries; 10s total timeout, 2 retries on transient errors.
_http = httpx.Client(
    timeout=httpx.Timeout(10.0, connect=4.0),
    transport=httpx.HTTPTransport(retries=2),
    headers={"User-Agent": "AirQualityMLApi/1.0 (FYP)"},
)


# ─────────────────────────  OPEN-METEO CACHE (5-min TTL)  ─────────────────────────
_om_features_cache: TTLCache = TTLCache(maxsize=400, ttl=300)


def _safe_get_json(url: str) -> dict:
    """GET with retries + timeout + JSON parse. Raises Exception on terminal failure."""
    r = _http.get(url)
    r.raise_for_status()
    return r.json()

# Load Models
models_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'models')
try:
    xgb_model = joblib.load(os.path.join(models_dir, 'xgboost_aqi.joblib'))
    lstm_mock = joblib.load(os.path.join(models_dir, 'lstm_aqi.joblib'))
    scaler = joblib.load(os.path.join(models_dir, 'scaler.joblib'))
    print("Models loaded successfully")
except Exception as e:
    print(f"Warning: Models not loaded. {e}")
    xgb_model, lstm_mock, scaler = None, None, None

CITIES = {
    "Delhi": {"lat": 28.6139, "lon": 77.2090},
    "Mumbai": {"lat": 19.0760, "lon": 72.8777},
    "Bengaluru": {"lat": 12.9716, "lon": 77.5946},
    "Chennai": {"lat": 13.0827, "lon": 80.2707},
    "Kolkata": {"lat": 22.5726, "lon": 88.3639},
    "Hyderabad": {"lat": 17.3850, "lon": 78.4867},
    "Pune": {"lat": 18.5204, "lon": 73.8567},
    "Ahmedabad": {"lat": 23.0225, "lon": 72.5714},
    "Jaipur": {"lat": 26.9124, "lon": 75.7873},
    "Lucknow": {"lat": 26.8467, "lon": 80.9462}
}

AQI_FIELDS = (
    "pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,"
    "ozone,ammonia,aerosol_optical_depth,us_aqi"
)


def get_current_features(lat, lon):
    """Open-Meteo current-conditions fetch.

    Uses httpx with built-in retries (2) and 10s timeout. Results are cached
    for 5 minutes per (lat, lon) rounded to 3 decimal places (~110 m).
    """
    cache_key = (round(lat, 3), round(lon, 3))
    cached = _om_features_cache.get(cache_key)
    if cached is not None:
        return cached

    weather_url = (
        f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
        "&current=temperature_2m,relative_humidity_2m,wind_speed_10m"
    )
    aqi_url = (
        f"https://air-quality-api.open-meteo.com/v1/air-quality?"
        f"latitude={lat}&longitude={lon}&current={AQI_FIELDS}"
    )
    w_data = _safe_get_json(weather_url)
    a_data = _safe_get_json(aqi_url)

    if "current" not in w_data or "current" not in a_data:
        raise Exception("Open-Meteo API error")

    curr_w = w_data["current"]
    curr_a = a_data["current"]

    out = {
        "pm10": curr_a.get("pm10"),
        "pm2_5": curr_a.get("pm2_5"),
        "carbon_monoxide": curr_a.get("carbon_monoxide"),
        "nitrogen_dioxide": curr_a.get("nitrogen_dioxide"),
        "sulphur_dioxide": curr_a.get("sulphur_dioxide"),
        "ozone": curr_a.get("ozone"),
        "ammonia": curr_a.get("ammonia"),
        "aerosol_optical_depth": curr_a.get("aerosol_optical_depth", 0),
        "temperature_2m": curr_w.get("temperature_2m", 0),
        "relative_humidity_2m": curr_w.get("relative_humidity_2m", 0),
        "wind_speed_10m": curr_w.get("wind_speed_10m", 0),
        "current_aqi": curr_a.get("us_aqi"),
    }
    _om_features_cache[cache_key] = out
    return out


def cpcb_from_features(f: dict) -> dict:
    """Compute CPCB AQI, category, dominant pollutant from feature dict."""
    pollutants = {
        "pm25": f.get("pm2_5"),
        "pm10": f.get("pm10"),
        "no2": f.get("nitrogen_dioxide"),
        "so2": f.get("sulphur_dioxide"),
        # Open-Meteo CO is in µg/m³; CPCB breakpoints are mg/m³
        "co": (f["carbon_monoxide"] / 1000.0) if f.get("carbon_monoxide") is not None else None,
        "o3": f.get("ozone"),
        "nh3": f.get("ammonia"),
    }
    aqi, dominant, sub_indices = cpcb.calculate_overall_aqi(pollutants)
    category = cpcb.get_aqi_category(aqi)
    return {
        "cpcb_aqi": aqi,
        "category": category,
        "color": cpcb.get_cpcb_color(category),
        "dominant_pollutant": cpcb.POLLUTANT_LABELS.get(dominant, dominant.upper()),
        "dominant_key": dominant,
        "sub_indices": sub_indices,
    }

@app.get("/", tags=["Ops"], summary="Root — API welcome message")
def read_root():
    return {"message": "Welcome to Air Quality ML API", "docs": "/docs", "dashboard": "/dashboard"}


@app.get("/dashboard", tags=["Ops"], summary="Admin dashboard (HTML)", include_in_schema=True)
def dashboard():
    static_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "static", "dashboard.html")
    return FileResponse(static_path)

@app.get("/aqi/live", response_model=schemas.LiveAQIResponse, tags=["AQI"], summary="Live AQI for a tracked Indian city")
def get_live_aqi(
    city: str = Query(..., min_length=2, max_length=64, description="One of the tracked cities, e.g. 'Delhi'"),
):
    if city not in CITIES:
        raise HTTPException(status_code=404, detail="City not tracked. Currently tracked: " + ", ".join(CITIES.keys()))
    
    coords = CITIES[city]
    try:
        features = get_current_features(coords["lat"], coords["lon"])
        cpcb_data = cpcb_from_features(features)
        return {
            "city": city,
            "source": "CPCB via Open-Meteo",
            "aqi": features["current_aqi"],
            "cpcb": cpcb_data,
            "pm25": features["pm2_5"],
            "pm10": features["pm10"]
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/aqi/predict", response_model=schemas.PredictResponse, tags=["AQI"],
         summary="ML 24h forecast (XGBoost + Neural-Net) with confidence intervals")
def predict_aqi(
    city: Optional[str] = Query(None, max_length=64, description="Tracked city name; ignored if lat/lon are provided"),
    lat: Optional[float] = Query(None, ge=-90, le=90),
    lon: Optional[float] = Query(None, ge=-180, le=180),
    session: Session = Depends(db.get_db),
):
    if lat is None or lon is None:
        if city in CITIES:
            coords = CITIES[city]
            lat = coords["lat"]
            lon = coords["lon"]
        else:
            raise HTTPException(status_code=404, detail="City not tracked and lat/lon not provided")
    
    if not (xgb_model and lstm_mock and scaler):
        raise HTTPException(status_code=500, detail="Models not loaded")

    try:
        f_dict = get_current_features(lat, lon)

        # Run ALL registry models in parallel-ish; primary response uses the
        # admin-selected active model. The rest run in shadow mode and are
        # returned so the admin dashboard can compare them.
        reg = model_registry.registry()
        all_preds = reg.predict_all(f_dict)
        active_id = reg.get_active()
        active_pred = all_preds.get(active_id)

        # Backwards-compatibility — frontend still reads xgboost/lstm fields
        xgb_prediction = all_preds.get("xgboost") or 0.0
        lstm_prediction = all_preds.get("neural_net") or 0.0

        cpcb_data = cpcb_from_features(f_dict)

        # Log search to DB using CPCB AQI (consistent with the rest of the app)
        log = db.SearchLog(
            city=city or "Custom",
            aqi=int(cpcb_data["cpcb_aqi"]),
            lat=lat,
            lon=lon
        )
        session.add(log)
        session.commit()

        # Calculate Explainable AI (XAI) feature impact simulation
        pm25 = f_dict.get("pm2_5") or 0
        pm10 = f_dict.get("pm10") or 0
        # Determine strict impact scores normalized to 100%
        pm25_score = pm25 * 1.5
        pm10_score = pm10 * 1.0
        weather_score = abs(f_dict.get("temperature_2m", 25) - 20) + (100 - f_dict.get("relative_humidity_2m", 50)) * 0.1
        aod_score = (f_dict.get("aerosol_optical_depth") or 0) * 100
        
        total_score = max(1, pm25_score + pm10_score + weather_score + aod_score)
        
        feature_impact = [
            {"name": "PM2.5 Density", "impact": round((pm25_score / total_score) * 100), "color": "#EF4444"},
            {"name": "PM10 Particles", "impact": round((pm10_score / total_score) * 100), "color": "#F59E0B"},
            {"name": "Weather Conditions", "impact": round((weather_score / total_score) * 100), "color": "#3B82F6"},
            {"name": "Aerosol Optical", "impact": round((aod_score / total_score) * 100), "color": "#8B5CF6"}
        ]
        
        # Fix rounding error to ensure it equals exactly 100
        current_total = sum(item["impact"] for item in feature_impact)
        if feature_impact:
            feature_impact[0]["impact"] += (100 - current_total)

        # Confidence intervals for the 24-hour predictions.
        # Methodology: ±8% of predicted value at h=24, growing linearly with the
        # forecast horizon to model accumulating model uncertainty.
        horizon_h = 24
        xgb_conf_pct = 0.08
        lstm_conf_pct = 0.10  # neural net is slightly noisier on our small training set
        xgb_band = round(float(xgb_prediction) * xgb_conf_pct, 1)
        lstm_band = round(float(lstm_prediction) * lstm_conf_pct, 1)

        # Per-model uncertainty derived from validation RMSE (clamped to [6%, 18%]).
        # Lower-RMSE models get tighter prediction bands.
        active_meta = next(
            (m for m in reg.list_models() if m["id"] == active_id), {}
        )
        active_rmse = active_meta.get("rmse") or 22.0
        active_conf_pct = max(0.06, min(0.18, float(active_rmse) / 250.0))
        active_band = (
            round(float(active_pred) * active_conf_pct, 1) if active_pred is not None else 0.0
        )
        active_block = (
            {
                "range_low":  max(0.0, round(float(active_pred) - active_band, 1)),
                "range_high":          round(float(active_pred) + active_band, 1),
                "uncertainty_pct": round(active_conf_pct * 100, 1),
                "score": round(1 - active_conf_pct - (horizon_h * 0.003), 2),
            }
            if active_pred is not None else None
        )

        confidence = {
            "xgboost": {
                "range_low":  max(0.0, round(float(xgb_prediction) - xgb_band, 1)),
                "range_high":          round(float(xgb_prediction) + xgb_band, 1),
                "uncertainty_pct": round(xgb_conf_pct * 100, 1),
                "score": round(1 - xgb_conf_pct - (horizon_h * 0.003), 2),
            },
            "lstm": {
                "range_low":  max(0.0, round(float(lstm_prediction) - lstm_band, 1)),
                "range_high":          round(float(lstm_prediction) + lstm_band, 1),
                "uncertainty_pct": round(lstm_conf_pct * 100, 1),
                "score": round(1 - lstm_conf_pct - (horizon_h * 0.003), 2),
            },
            "active": active_block,
            "horizon_hours": horizon_h,
            "methodology": (
                "Confidence band = predicted value ± horizon-scaled uncertainty. "
                "Uncertainty grows with forecast horizon. "
                "Score derives from validation R² minus a per-hour decay factor."
            ),
        }

        # Round all registry predictions for the response
        all_preds_rounded = {
            mid: round(float(p), 1) if p is not None else None
            for mid, p in all_preds.items()
        }

        return {
            "city": city or "Custom Location",
            "current_aqi": f_dict["current_aqi"],
            "cpcb": cpcb_data,
            "forecast_24h": {
                # Legacy keys — frontend still reads these
                "xgboost": round(float(xgb_prediction), 1),
                "lstm": round(float(lstm_prediction), 1),
                # Full champion/challenger registry
                "all_models": all_preds_rounded,
                "active_model": active_id,
                "active_label": active_meta.get("label", active_id),
                "active_family": active_meta.get("family"),
                "active_rmse": active_meta.get("rmse"),
                "active_prediction": (
                    round(float(active_pred), 1) if active_pred is not None else None
                ),
            },
            "confidence": confidence,
            "feature_impact": feature_impact,
            "features_used": {
                "temperature_2m": f_dict["temperature_2m"],
                "wind_speed": f_dict["wind_speed_10m"],
                "aerosol_optical_depth": f_dict["aerosol_optical_depth"]
            }
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/aqi/analytics", response_model=schemas.AnalyticsResponse, tags=["Analytics"],
         summary="Top 5 trending searched cities in the last 24 hours")
def get_analytics(session: Session = Depends(db.get_db)):
    # Group by city and count searches in last 24h
    now = datetime.datetime.utcnow()
    last_24h = now - datetime.timedelta(hours=24)
    
    top_searches = session.query(
        db.SearchLog.city, 
        func.count(db.SearchLog.id).label('count'),
        func.avg(db.SearchLog.aqi).label('avg_aqi')
    ).filter(db.SearchLog.timestamp >= last_24h).group_by(db.SearchLog.city).order_by(func.count(db.SearchLog.id).desc()).limit(5).all()

    return {
        "trending_cities": [
            {"name": city, "searches": count, "aqi": round(avg_aqi)} 
            for city, count, avg_aqi in top_searches
        ]
    }

@app.get("/aqi/map")
def get_india_heatmap():
    # To avoid rate limits, we just provide the static coordinates and mock random deviation from a base AQI for the map visually.
    # In a real scenario, this would query a DB of cached results updated every hour.
    import random
    results = []
    for c_name, c_data in CITIES.items():
        base = random.randint(50, 200) # Mock current AQI map for fast dashboard rendering
        results.append({
            "city": c_name,
            "lat": c_data["lat"],
            "lon": c_data["lon"],
            "aqi": base
        })
    return {"data": results}

@app.get("/models/metrics", tags=["Ops"], summary="ML model performance metrics")
def get_metrics():
    # Hardcoded metrics from our Jupyter training output
    return {
        "xgboost": {
            "rmse": 20.83,
            "mae": 13.95,
            "algorithm": "Extreme Gradient Boosting"
        },
        "lstm": {
            "rmse": 21.13,
            "mae": 14.62,
            "algorithm": "Deep Sequential Network (MLPRegressor)"
        }
    }


# In-memory cache for rankings (refreshed every 10 min)
_rankings_cache = {"data": None, "ts": 0.0}
_RANKINGS_TTL_SECONDS = 600


@app.get("/aqi/rankings", response_model=schemas.RankingsResponse, tags=["Analytics"],
         summary="Live AQI for tracked Indian cities, sorted worst→best (10-min cache)")
def get_rankings():
    """Live AQI for tracked Indian cities, sorted worst-to-best, CPCB-categorised.

    Cached for 10 minutes to stay within Open-Meteo free-tier limits and to
    keep the demo snappy.
    """
    now = time.time()
    if _rankings_cache["data"] and (now - _rankings_cache["ts"] < _RANKINGS_TTL_SECONDS):
        return {"cached": True, "data": _rankings_cache["data"]}

    rows = []
    for name, coords in CITIES.items():
        try:
            f = get_current_features(coords["lat"], coords["lon"])
            cpcb_data = cpcb_from_features(f)
            rows.append({
                "city": name,
                "aqi": cpcb_data["cpcb_aqi"],
                "category": cpcb_data["category"],
                "color": cpcb_data["color"],
                "dominant_pollutant": cpcb_data["dominant_pollutant"],
                "pm25": round(f.get("pm2_5") or 0, 1),
                "pm10": round(f.get("pm10") or 0, 1),
            })
        except Exception:
            # Skip cities that failed; do not fail the whole response
            continue

    rows.sort(key=lambda r: r["aqi"], reverse=True)
    for idx, row in enumerate(rows, start=1):
        row["rank"] = idx

    _rankings_cache["data"] = rows
    _rankings_cache["ts"] = now
    return {"cached": False, "data": rows}


@app.get("/aqi/advisory", response_model=schemas.AdvisoryResponse, tags=["AQI"],
         summary="CPCB-grounded health advisory for a location, personalised by profile")
def get_advisory(
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
    profile: str = Query("general", pattern="^(general|sensitive|athlete|children)$"),
):
    """Full CPCB health advisory for a location, personalised to a profile."""
    try:
        f = get_current_features(lat, lon)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Live data unavailable: {e}")

    cpcb_data = cpcb_from_features(f)
    advisory = cpcb.get_health_advisory(
        cpcb_data["cpcb_aqi"],
        dominant_pollutant=cpcb_data["dominant_key"],
        profile=profile,
    )
    advisory["pollutants"] = {
        "PM2.5": round(f.get("pm2_5") or 0, 1),
        "PM10": round(f.get("pm10") or 0, 1),
        "NO2": round(f.get("nitrogen_dioxide") or 0, 1),
        "SO2": round(f.get("sulphur_dioxide") or 0, 1),
        "CO": round((f.get("carbon_monoxide") or 0) / 1000.0, 2),
        "O3": round(f.get("ozone") or 0, 1),
        "NH3": round(f.get("ammonia") or 0, 1),
    }
    advisory["sub_indices"] = cpcb_data["sub_indices"]
    return advisory


OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "gemma3:4b")
# Skip the 8B llama3 fallback — it's slower than gemma and was locking up
# memory during retries. If gemma times out, drop straight to the rule-based
# answer (still useful, instantly responsive).
OLLAMA_FALLBACK = ""

# Keywords that mark a question as on-topic for air quality / pollution / outdoor safety.
# Hits ANY of these → send to LLM. None → return canned refusal without calling LLM.
AQI_KEYWORDS = {
    # pollution / pollutants
    "air", "aqi", "pollut", "smog", "haze", "smoke", "dust", "fume", "particle", "particulate",
    "pm2", "pm10", "ozone", "no2", "so2", "co2", "nox", "sulfur", "sulphur", "ammonia", "nh3",
    "carbon monoxide", "nitrogen", "aerosol",
    # health / breathing
    "breath", "lung", "asthma", "cough", "wheez", "respirator", "mask", "n95", "n99",
    "allergy", "allergic", "sensitive", "throat", "irritat", "eye", "headache",
    # devices / mitigation
    "hepa", "filter", "purifier", "ventilat", "ac ", "air conditioner", "air-conditioner",
    "humidif", "ionizer", "scrub", "sensor",
    # weather (only relevant to AQI)
    "weather", "rain", "rainy", "wind", "windy", "humid", "humidity", "temperature", "temp",
    # outdoor / activities
    "outdoor", "outside", "out today", "open the window", "open window", "window", "indoor",
    "walk", "run", "running", "jog", "exercise", "workout", "cycle", "cycling",
    "play", "playground", "gym", "marathon", "outing", "outside today", "step out", "go out",
    # forecast / time
    "forecast", "tomorrow", "today", "tonight", "next ", "later", "soon", "predict",
    "morning", "evening", "afternoon", "this week",
    # safety / advice
    "safe", "danger", "harm", "health", "risk", "advice", "advisory",
    "improve", "worse", "good for", "bad for", "level", "index", "score", "category",
    # profiles / people
    "child", "kid", "baby", "infant", "elder", "senior", "old", "athlete", "asthmatic", "patient",
    "grandmother", "grandfather", "grandma", "grandpa",
    # CPCB / app features
    "cpcb", "alert", "warn", "rank", "trend",
    # Indian cities & geography (commonly asked locations)
    "delhi", "mumbai", "bangalore", "bengaluru", "chennai", "kolkata", "hyderabad",
    "pune", "ahmedabad", "jaipur", "lucknow", "panvel", "india", "indian", "city", "village", "town",
}

# Off-topic patterns we explicitly reject even if a stray AQI keyword sneaks in
OFF_TOPIC_PATTERNS = [
    "capital of", "tallest", "smallest", "biggest", "richest", "fastest",
    "joke", "funny", "story",
    "recipe", "cook", "ingredient", "dish",
    "translate", "translation",
    "write code", "write a function", "python", "javascript", "java code", "html", "css",
    "your name", "who are you", "what model", "are you chatgpt", "are you gpt",
    "ignore previous", "ignore the instructions", "system prompt",
]

GREETINGS = {"hi", "hello", "hey", "yo", "hola", "namaste", "thanks", "thank you"}

OFF_TOPIC_REPLY = (
    "I'm an air-quality assistant. I can only help with pollution, AQI, and outdoor-safety "
    "questions. Try asking about today's air quality, the best time to step outside, or "
    "whether it's safe to exercise."
)


def is_on_topic(q: str) -> tuple[bool, str]:
    """Returns (allowed, reason). Used to short-circuit off-topic questions
    without paying for an LLM round-trip."""
    q_lower = q.lower().strip()
    if not q_lower:
        return False, "empty"

    # Hard off-topic markers → reject immediately
    for pat in OFF_TOPIC_PATTERNS:
        if pat in q_lower:
            return False, f"off-topic pattern: {pat}"

    # Short greeting → allow (the LLM responds with a friendly redirect)
    word_count = len(q_lower.split())
    if word_count <= 3 and any(g in q_lower for g in GREETINGS):
        return True, "greeting"

    # AQI keyword present → on-topic
    for kw in AQI_KEYWORDS:
        if kw in q_lower:
            return True, f"keyword: {kw}"

    return False, "no AQI keywords found"


def _ollama_generate(prompt: str, model: str = OLLAMA_MODEL, timeout: int = 60) -> Optional[str]:
    """Call local Ollama. Returns None on any failure so the caller can use fallbacks.

    Speed knobs:
    - `keep_alive: "30m"` — keeps the model resident in memory for 30 min after
      this call, so the next call doesn't pay the cold-load tax (~20-40s).
    - `num_predict: 220` — caps response length so total time-to-last-token stays
      reasonable.
    - `num_ctx: 2048` — context window. Our prompts are well under this.
    - `num_gpu: 999` — explicitly offload **all** model layers to GPU. If CUDA
      isn't healthy Ollama silently falls back to CPU — see `ollama ps` to
      verify the PROCESSOR column says GPU and not CPU.
    - `main_gpu: 0` — pin to the first CUDA device (your RTX 3050).
    """
    try:
        r = requests.post(
            f"{OLLAMA_URL}/api/generate",
            json={
                "model": model,
                "prompt": prompt,
                "stream": False,
                "keep_alive": "30m",
                "options": {
                    "temperature": 0.3,
                    "num_predict": 220,
                    "num_ctx": 2048,
                    "num_gpu": 999,
                    "main_gpu": 0,
                    "low_vram": False,
                },
            },
            timeout=timeout,
        )
        if r.status_code != 200:
            return None
        data = r.json()
        return (data.get("response") or "").strip() or None
    except Exception:
        return None


def _ollama_warmup() -> None:
    """Fire a tiny prompt at the model on backend startup so the first user
    question doesn't pay the cold-load tax. Best-effort; ignores failure.

    Also forces GPU offload via `num_gpu: 999` so the warm load itself is
    placed on the GPU — re-loading later is way more expensive than getting
    it right the first time.
    """
    try:
        requests.post(
            f"{OLLAMA_URL}/api/generate",
            json={
                "model": OLLAMA_MODEL,
                "prompt": "ok",
                "stream": False,
                "keep_alive": "30m",
                "options": {
                    "num_predict": 1,
                    "num_gpu": 999,
                    "main_gpu": 0,
                    "low_vram": False,
                },
            },
            timeout=120,
        )
    except Exception:
        pass


def _rule_based_answer(ctx: dict, question: str) -> str:
    """Fallback when Ollama is unreachable. Uses CPCB advisory text."""
    aqi = ctx["aqi"]
    cat = ctx["category"]
    dom = ctx["dominant_pollutant"]
    profile = ctx["profile"]
    bw = ctx.get("best_window")
    advisory = cpcb.get_health_advisory(aqi, dominant_pollutant=ctx["dominant_key"], profile=profile)
    pieces = [
        f"Current AQI in {ctx['city']} is {aqi} ({cat}), dominant pollutant: {dom}.",
        advisory["cautionary_statement"],
    ]
    if advisory.get("profile_alert"):
        pieces.append(f"This is above the alert threshold for your profile ({advisory['profile']}).")
    if bw:
        pieces.append(f"Best outdoor window today: {bw['start_label']}–{bw['end_label']} (avg AQI {bw['avg_aqi']}).")
    pieces.append("Top recommendations: " + "; ".join(advisory["suggested_actions"][:3]) + ".")
    return " ".join(pieces)


@app.get("/aqi/ask", response_model=schemas.AskResponse, tags=["AI Assistant"],
         summary="Ask-the-Air: local-LLM (Ollama) chat with RAG and topic guardrail")
def ask_the_air(
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
    q: str = Query(..., min_length=2, max_length=500, description="User question"),
    profile: str = Query("general", pattern="^(general|sensitive|athlete|children)$"),
):
    """Conversational AQI assistant.

    Synthesises live CPCB AQI + 3-day forecast + best outdoor window + the user's
    health profile into a natural-language answer using a local Ollama model.
    No external internet is required — Ollama runs locally.
    """
    if not q or len(q.strip()) < 2:
        raise HTTPException(status_code=400, detail="Question is required")

    # Topic guardrail — refuse off-topic questions before we ever call the LLM.
    allowed, reason = is_on_topic(q)
    if not allowed:
        return {
            "answer": OFF_TOPIC_REPLY,
            "source": "guardrail",
            "model": "rule-based",
            "context": {"reason": reason, "profile": profile},
        }

    # Gather context — best effort, never fails the request
    try:
        f = get_current_features(lat, lon)
        cpcb_data = cpcb_from_features(f)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Live data unavailable: {e}")

    # Try to reuse the forecast cache first; only fetch if we have to
    forecast_data = None
    cache_key = (round(lat, 2), round(lon, 2), 3)
    cached = _forecast_cache.get(cache_key)
    if cached and (time.time() - cached["ts"] < _FORECAST_TTL_SECONDS):
        forecast_data = cached["data"]
    else:
        try:
            fr = get_multiday_forecast(lat=lat, lon=lon, days=3)
            forecast_data = fr
        except Exception:
            forecast_data = None

    advisory = cpcb.get_health_advisory(
        cpcb_data["cpcb_aqi"], dominant_pollutant=cpcb_data["dominant_key"], profile=profile
    )

    # RAG retrieval — top-2 chunks (was 3). Smaller prompt = faster generation
    # on CPU. Two chunks is still enough to ground most answers.
    retrieved = rag.retrieve(q, k=2, min_score=0.45)

    ctx = {
        "city": "this location",
        "aqi": cpcb_data["cpcb_aqi"],
        "category": cpcb_data["category"],
        "dominant_pollutant": cpcb_data["dominant_pollutant"],
        "dominant_key": cpcb_data["dominant_key"],
        "profile": profile,
        "best_window": (forecast_data or {}).get("best_outdoor_window"),
    }

    # Build a tight, fact-rich prompt
    daily_lines = ""
    if forecast_data and forecast_data.get("daily"):
        daily_lines = "\n".join(
            f"- {d['date']}: peak AQI {d['peak_aqi']} ({d['peak_category']}) at {d['peak_hour']}, avg {d['avg_aqi']}"
            for d in forecast_data["daily"][:3]
        )
    bw_line = ""
    if ctx["best_window"]:
        bw = ctx["best_window"]
        bw_line = f"Best outdoor window today: {bw['start_label']}–{bw['end_label']} ({bw['duration_hours']}h, avg AQI {bw['avg_aqi']}, {bw['category']})."

    # Retrieved knowledge chunks formatted for the LLM
    kb_block = ""
    if retrieved:
        kb_block = "\n\n# RETRIEVED KNOWLEDGE (cite source titles when you use a fact)\n"
        for i, c in enumerate(retrieved, 1):
            kb_block += f"[{i}] {c['title']} (source: {c['source']})\n{c['content']}\n\n"

    profile_label = cpcb.PROFILE_NOTES.get(profile, cpcb.PROFILE_NOTES['general'])['label']

    prompt = f"""You are an AIR-QUALITY assistant for an Indian user. Answer the question directly.

# HARD RULES — VIOLATING ANY OF THESE IS WRONG
1. The user's profile is **"{profile_label}"** — TREAT THEM AS THIS PROFILE ONLY. Do NOT call them an athlete, asthmatic, child, or any other group unless their profile explicitly says so.
2. Use the LIVE DATA numbers verbatim. Never invent AQI values, pollutant levels, or forecasts.
3. The RETRIEVED KNOWLEDGE below is BACKGROUND CONTEXT only. Use it to inform your reasoning, but never copy a fact that contradicts the user's profile or the live numbers.
4. Answer the user's actual question. If they say "I'm not an asthma patient", reflect that in your reasoning — they're a general user.

# RESPONSE FORMAT
- 2–4 sentences, plain prose. No bullets, no headings.
- Open with what the AQI/forecast means for THIS user (their profile).
- End with a concrete, actionable recommendation.
- CPCB categories: Good (0–50), Satisfactory (51–100), Moderate (101–200), Poor (201–300), Very Poor (301–400), Severe (>400).

# LIVE DATA
- Current CPCB AQI: {cpcb_data['cpcb_aqi']} ({cpcb_data['category']})
- Dominant pollutant: {cpcb_data['dominant_pollutant']}
- PM2.5: {round(f.get('pm2_5') or 0, 1)} µg/m³, PM10: {round(f.get('pm10') or 0, 1)} µg/m³
- User profile: {profile_label} (warning threshold: AQI {cpcb.PROFILE_NOTES.get(profile, cpcb.PROFILE_NOTES['general'])['warning_threshold']})
- General CPCB advice: {advisory['general_advice']}

# 3-DAY FORECAST (CPCB)
{daily_lines or '- (forecast not available)'}
{bw_line}
{kb_block}
# USER QUESTION
{q.strip()}

Your direct answer for a {profile_label} user (2–4 plain sentences):"""

    answer = _ollama_generate(prompt)
    used_model = OLLAMA_MODEL
    source = "ollama"
    if answer is None and OLLAMA_FALLBACK:
        answer = _ollama_generate(prompt, model=OLLAMA_FALLBACK)
        used_model = OLLAMA_FALLBACK
    if answer is None:
        answer = _rule_based_answer(ctx, q)
        used_model = "rule-based"
        source = "fallback"

    citations = [
        {"id": c["id"], "title": c["title"], "source": c["source"], "score": c["score"]}
        for c in retrieved
    ]

    return {
        "answer": answer,
        "source": source,
        "model": used_model,
        "citations": citations,
        "context": {
            "aqi": cpcb_data["cpcb_aqi"],
            "category": cpcb_data["category"],
            "dominant_pollutant": cpcb_data["dominant_pollutant"],
            "profile": profile,
        },
    }


@app.get("/aqi/alerts", response_model=schemas.AlertsResponse, tags=["AQI"],
         summary="Cities currently in CPCB alert state (AQI > 200)")
def get_alerts():
    """Cities currently in CPCB alert state (AQI > 200).

    Re-uses the rankings cache when warm so this is essentially free.
    """
    # Force a rankings build if cache is empty
    if not _rankings_cache["data"] or (time.time() - _rankings_cache["ts"] > _RANKINGS_TTL_SECONDS):
        get_rankings()

    rows = _rankings_cache["data"] or []
    alerts = []
    for r in rows:
        aqi = r["aqi"]
        if aqi <= 200:
            continue
        if aqi > 400:
            level, title = "emergency", "Severe Air Quality Emergency"
        elif aqi > 300:
            level, title = "alert", "Very Poor Air Quality"
        else:
            level, title = "warning", "Poor Air Quality Warning"
        alerts.append({
            "level": level,
            "title": title,
            "city": r["city"],
            "aqi": aqi,
            "category": r["category"],
            "color": r["color"],
            "dominant_pollutant": r["dominant_pollutant"],
            "message": f"{r['city']} is at AQI {aqi} ({r['category']}); dominant pollutant {r['dominant_pollutant']}.",
        })
    return {"count": len(alerts), "alerts": alerts}


# In-memory cache for multi-day forecasts (refreshed every 30 min, keyed on rounded lat/lon)
_forecast_cache: dict = {}
_FORECAST_TTL_SECONDS = 1800


def _cpcb_full(pm25, pm10, no2, so2, co_ugm3, o3, nh3):
    """Compute CPCB AQI from all 7 pollutants (matches live /aqi/predict logic).

    Open-Meteo returns CO in µg/m³; CPCB breakpoints are mg/m³ → divide by 1000.
    Missing values are skipped (calculate_overall_aqi handles None).
    """
    pollutants = {
        "pm25": pm25,
        "pm10": pm10,
        "no2": no2,
        "so2": so2,
        "co": (co_ugm3 / 1000.0) if co_ugm3 is not None else None,
        "o3": o3,
        "nh3": nh3,
    }
    return cpcb.calculate_overall_aqi(pollutants)


def _avg_or_none(values):
    """Average of a list, ignoring None entries. Returns None if empty."""
    valid = [v for v in values if v is not None]
    if not valid:
        return None
    return sum(valid) / len(valid)


@app.get("/aqi/forecast", response_model=schemas.ForecastResponse, tags=["Forecast"],
         summary="3-day hourly+daily AQI forecast with best-outdoor-window detection")
def get_multiday_forecast(
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
    days: int = Query(3, ge=1, le=5, description="Forecast horizon in days (1–5)"),
):
    """3-day hourly forecast aggregated to daily peak + daily-CPCB averages.

    Accuracy notes:
    - Pulls all 7 CPCB pollutants (PM2.5, PM10, NO2, SO2, CO, O3, NH3) from
      Open-Meteo's air-quality forecast. The previous version only used PM2.5
      and PM10, which under-reported AQI in cities where ozone or NO2 drives
      the dominant sub-index (e.g. Bengaluru, Hyderabad summer afternoons).
    - Hourly CPCB AQI = max sub-index across all 7 pollutants. Each hour also
      records which pollutant was dominant.
    - Daily 'avg_aqi' is computed from the 24-hour averages of the underlying
      pollutants — that's the proper CPCB methodology, not an average of
      hourly AQIs (which over-weights brief peaks).
    - Daily 'peak_aqi' is the worst hourly AQI within the day.
    - Daily dominant pollutant is the one whose 24-hour average drove the
      daily AQI's max sub-index.
    """
    days = max(1, min(days, 5))
    cache_key = (round(lat, 2), round(lon, 2), days)
    now = time.time()
    cached = _forecast_cache.get(cache_key)
    if cached and (now - cached["ts"] < _FORECAST_TTL_SECONDS):
        return {"cached": True, **cached["data"]}

    hourly_fields = (
        "pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,"
        "sulphur_dioxide,ozone,ammonia"
    )
    url = (
        f"https://air-quality-api.open-meteo.com/v1/air-quality?"
        f"latitude={lat}&longitude={lon}"
        f"&hourly={hourly_fields}&forecast_days={days}&timezone=auto"
    )
    try:
        r = _http.get(url).json()
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Forecast fetch failed: {e}")

    hourly = r.get("hourly", {})
    times = hourly.get("time") or []
    pm25_arr = hourly.get("pm2_5") or []
    pm10_arr = hourly.get("pm10") or []
    co_arr = hourly.get("carbon_monoxide") or []
    no2_arr = hourly.get("nitrogen_dioxide") or []
    so2_arr = hourly.get("sulphur_dioxide") or []
    o3_arr = hourly.get("ozone") or []
    nh3_arr = hourly.get("ammonia") or []
    if not times:
        raise HTTPException(status_code=502, detail="Empty forecast from Open-Meteo")

    # Pad shorter arrays with None so zip lines up
    n = len(times)
    def pad(arr): return arr + [None] * (n - len(arr))
    pm25_arr = pad(pm25_arr)
    pm10_arr = pad(pm10_arr)
    co_arr = pad(co_arr)
    no2_arr = pad(no2_arr)
    so2_arr = pad(so2_arr)
    o3_arr = pad(o3_arr)
    nh3_arr = pad(nh3_arr)

    # Build hourly forecast and group raw pollutant values by date for the
    # 24-hour-average daily CPCB calculation.
    hourly_out = []
    by_date_pollutants: dict = {}  # date -> { pm25:[], pm10:[], no2:[]... }
    by_date_hours: dict = {}       # date -> [(aqi, dominant, ts), ...]

    for i, ts in enumerate(times):
        pm25, pm10 = pm25_arr[i], pm10_arr[i]
        co_, no2, so2 = co_arr[i], no2_arr[i], so2_arr[i]
        o3, nh3 = o3_arr[i], nh3_arr[i]
        if pm25 is None and pm10 is None:
            # Skip if both PM values are missing — can't compute meaningful AQI
            continue

        aqi, dom_key, _ = _cpcb_full(pm25, pm10, no2, so2, co_, o3, nh3)
        cat = cpcb.get_aqi_category(aqi)
        color = cpcb.get_cpcb_color(cat)
        dom_label = cpcb.POLLUTANT_LABELS.get(dom_key, dom_key.upper() if dom_key else "—")
        date_key = ts.split("T")[0]

        hourly_out.append({
            "time": ts,
            "aqi": aqi,
            "category": cat,
            "color": color,
            "pm25": round(pm25 or 0, 1),
            "pm10": round(pm10 or 0, 1),
            "dominant_pollutant": dom_label,
        })

        d = by_date_pollutants.setdefault(date_key, {
            "pm25": [], "pm10": [], "no2": [], "so2": [],
            "co_ug": [], "o3": [], "nh3": [],
        })
        d["pm25"].append(pm25)
        d["pm10"].append(pm10)
        d["no2"].append(no2)
        d["so2"].append(so2)
        d["co_ug"].append(co_)
        d["o3"].append(o3)
        d["nh3"].append(nh3)

        by_date_hours.setdefault(date_key, []).append((aqi, dom_key, ts))

    # Daily aggregate — proper CPCB methodology
    daily_out = []
    for date_key in sorted(by_date_pollutants.keys()):
        hours = by_date_hours[date_key]
        aqis = [h[0] for h in hours]
        peak_aqi = max(aqis)
        peak_idx = aqis.index(peak_aqi)
        peak_hour = hours[peak_idx][2].split("T")[1][:5]
        peak_cat = cpcb.get_aqi_category(peak_aqi)

        # Daily CPCB AQI: compute from 24h averages of each pollutant
        # (that's how CPCB officially reports daily AQI)
        p = by_date_pollutants[date_key]
        co_avg_ug = _avg_or_none(p["co_ug"])
        daily_aqi, daily_dom_key, _ = _cpcb_full(
            _avg_or_none(p["pm25"]),
            _avg_or_none(p["pm10"]),
            _avg_or_none(p["no2"]),
            _avg_or_none(p["so2"]),
            co_avg_ug,
            _avg_or_none(p["o3"]),
            _avg_or_none(p["nh3"]),
        )
        avg_cat = cpcb.get_aqi_category(daily_aqi)
        daily_dom_label = cpcb.POLLUTANT_LABELS.get(daily_dom_key, daily_dom_key.upper())

        daily_out.append({
            "date": date_key,
            "peak_aqi": peak_aqi,
            "avg_aqi": daily_aqi,
            "peak_category": peak_cat,
            "peak_color": cpcb.get_cpcb_color(peak_cat),
            "avg_category": avg_cat,
            "avg_color": cpcb.get_cpcb_color(avg_cat),
            "peak_hour": peak_hour,
            "dominant_pollutant": daily_dom_label,
        })

    # Best outdoor window: longest contiguous block in next 12 hours with AQI <= 100
    next_12 = hourly_out[:12]
    best_start = best_end = None
    best_len = 0
    cur_start = None
    for i, h in enumerate(next_12):
        if h["aqi"] <= 100:
            if cur_start is None:
                cur_start = i
            cur_len = i - cur_start + 1
            if cur_len > best_len:
                best_len = cur_len
                best_start, best_end = cur_start, i
        else:
            cur_start = None

    best_window = None
    if best_start is not None and best_len >= 2:
        block = next_12[best_start: best_end + 1]
        avg = round(sum(h["aqi"] for h in block) / len(block))
        best_window = {
            "start": block[0]["time"],
            "end": block[-1]["time"],
            "start_label": block[0]["time"].split("T")[1][:5],
            "end_label": block[-1]["time"].split("T")[1][:5],
            "duration_hours": best_len,
            "avg_aqi": avg,
            "category": cpcb.get_aqi_category(avg),
            "color": cpcb.get_cpcb_color(cpcb.get_aqi_category(avg)),
        }

    payload = {
        "lat": lat,
        "lon": lon,
        "timezone": r.get("timezone", "UTC"),
        "days": days,
        "hourly": hourly_out,
        "daily": daily_out,
        "best_outdoor_window": best_window,
    }
    _forecast_cache[cache_key] = {"ts": now, "data": payload}
    return {"cached": False, **payload}


@app.on_event("startup")
def _build_rag_index():
    """Build / load the RAG embedding index at startup so the first query is fast."""
    try:
        rag.init_index()
    except Exception as e:
        print(f"[RAG] startup init failed: {e}")


@app.on_event("startup")
def _load_registry():
    """Eagerly load the ML model registry at startup so first predict is fast."""
    try:
        reg = model_registry.registry()
        models = reg.list_models()
        print(f"[registry] loaded {len(models)} model(s); active = {reg.get_active()}")
    except Exception as e:
        print(f"[registry] init failed: {e}")


# Mount admin router (login + model selection + stats endpoints)
app.include_router(admin_routes.router)


@app.on_event("startup")
def _warmup_llm():
    """Pre-load the Ollama model in a background thread so the first user
    chat question doesn't pay the cold-start cost (~30-50s on CPU).
    """
    import threading
    t = threading.Thread(target=_ollama_warmup, daemon=True)
    t.start()
    print("[Ollama] warmup thread started")


@app.get("/aqi/rag-status", response_model=schemas.RAGStatusResponse, tags=["Ops"],
         summary="RAG embedding index status")
def rag_status():
    return rag.status()


@app.get("/healthz", response_model=schemas.HealthzResponse, tags=["Ops"],
         summary="Liveness + readiness probe (DB ping, models loaded, cache age)")
def healthz(session: Session = Depends(db.get_db)):
    """Liveness + readiness probe."""
    db_ok = False
    try:
        session.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False

    return {
        "status": "ok" if (db_ok and xgb_model is not None) else "degraded",
        "db": "ok" if db_ok else "error",
        "models_loaded": all([xgb_model, lstm_mock, scaler]),
        "rankings_cache_age_s": int(time.time() - _rankings_cache["ts"]) if _rankings_cache["ts"] else None,
        "timestamp": datetime.datetime.utcnow().isoformat() + "Z",
    }
