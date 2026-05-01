"""
Admin authentication + endpoints.

Stack:
  - POST /admin/login  { username, password } -> { token }
  - GET  /admin/me                            (authenticated session check)
  - GET  /admin/models                        (list registry + metrics + active)
  - POST /admin/models/active { model: ... }  (switch active model)
  - GET  /admin/stats                         (DB analytics + cache state)
  - GET  /admin/predictions                   (live multi-model side-by-side)

Auth is intentionally simple: bcrypt-free hashed-password compare against an
env-configurable admin user, with ephemeral in-memory session tokens. This is
appropriate for a demo / coursework — for true production you'd swap to
PyJWT + a managed user store.
"""

from __future__ import annotations

import hashlib
import json
import os
import secrets
import time
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from . import db
from . import model_registry
from sqlalchemy.orm import Session
from sqlalchemy import func, text
import datetime

router = APIRouter()


# ─────────────────────────  AUTH  ─────────────────────────

# Default credentials — overridable via env. Demo defaults; rotate for prod.
ADMIN_USER = os.getenv("ADMIN_USER", "admin")
ADMIN_PASS = os.getenv("ADMIN_PASS", "admin123")
SESSION_TTL_SECONDS = 60 * 60 * 8  # 8 hours

_sessions: dict[str, dict] = {}  # token -> {"user", "expires_at"}


def _hash(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def _new_token(user: str) -> str:
    token = secrets.token_urlsafe(32)
    _sessions[token] = {"user": user, "expires_at": time.time() + SESSION_TTL_SECONDS}
    # Sweep expired sessions opportunistically
    now = time.time()
    for t in list(_sessions.keys()):
        if _sessions[t]["expires_at"] < now:
            _sessions.pop(t, None)
    return token


def _verify_token(token: Optional[str]) -> dict:
    if not token:
        raise HTTPException(status_code=401, detail="Missing auth token")
    sess = _sessions.get(token)
    if not sess or sess["expires_at"] < time.time():
        raise HTTPException(status_code=401, detail="Session expired or invalid")
    return sess


def require_admin(authorization: Optional[str] = Header(None)) -> dict:
    """FastAPI dependency: extracts Bearer token + verifies session."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer token")
    return _verify_token(authorization.split(" ", 1)[1].strip())


# ─────────────────────────  PYDANTIC SCHEMAS  ─────────────────────────

class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=64)
    password: str = Field(..., min_length=1, max_length=128)


class LoginResponse(BaseModel):
    token: str
    user: str
    expires_in: int


class SetActiveRequest(BaseModel):
    model: str


# ─────────────────────────  LOGIN  ─────────────────────────

@router.post("/admin/login", response_model=LoginResponse, tags=["Admin"])
def admin_login(req: LoginRequest):
    if req.username != ADMIN_USER:
        raise HTTPException(status_code=401, detail="Invalid credentials")
    if _hash(req.password) != _hash(ADMIN_PASS):
        raise HTTPException(status_code=401, detail="Invalid credentials")

    token = _new_token(req.username)
    return {"token": token, "user": req.username, "expires_in": SESSION_TTL_SECONDS}


@router.get("/admin/me", tags=["Admin"])
def admin_me(session: dict = Depends(require_admin)):
    return {
        "user": session["user"],
        "expires_at": session["expires_at"],
        "expires_in": max(0, int(session["expires_at"] - time.time())),
    }


@router.post("/admin/logout", tags=["Admin"])
def admin_logout(authorization: Optional[str] = Header(None)):
    if authorization and authorization.lower().startswith("bearer "):
        tok = authorization.split(" ", 1)[1].strip()
        _sessions.pop(tok, None)
    return {"ok": True}


# ─────────────────────────  MODEL REGISTRY ENDPOINTS  ─────────────────────────

@router.get("/admin/models", tags=["Admin"])
def list_models(session: dict = Depends(require_admin)):
    reg = model_registry.registry()
    return {
        "active": reg.get_active(),
        "models": reg.list_models(),
    }


@router.post("/admin/models/active", tags=["Admin"])
def set_active_model(req: SetActiveRequest, session: dict = Depends(require_admin)):
    reg = model_registry.registry()
    if not reg.set_active(req.model):
        raise HTTPException(status_code=404, detail=f"Unknown model id: {req.model}")
    return {"ok": True, "active": reg.get_active()}


# ─────────────────────────  STATS / SYSTEM  ─────────────────────────

@router.get("/admin/stats", tags=["Admin"])
def admin_stats(session: dict = Depends(require_admin),
                dbs: Session = Depends(db.get_db)):
    now = datetime.datetime.utcnow()
    last_24h = now - datetime.timedelta(hours=24)

    total_searches = dbs.execute(text("SELECT COUNT(*) FROM search_logs")).scalar() or 0
    last_24h_searches = dbs.query(func.count(db.SearchLog.id))\
        .filter(db.SearchLog.timestamp >= last_24h).scalar() or 0

    top_cities = dbs.query(
        db.SearchLog.city,
        func.count(db.SearchLog.id).label("count"),
        func.avg(db.SearchLog.aqi).label("avg_aqi"),
    ).filter(db.SearchLog.timestamp >= last_24h)\
     .group_by(db.SearchLog.city)\
     .order_by(func.count(db.SearchLog.id).desc())\
     .limit(10).all()

    recent = dbs.query(db.SearchLog)\
        .order_by(db.SearchLog.timestamp.desc()).limit(15).all()

    return {
        "totals": {
            "total_searches": int(total_searches),
            "searches_24h":   int(last_24h_searches),
        },
        "top_cities_24h": [
            {"city": c, "count": int(n), "avg_aqi": round(float(a or 0))}
            for c, n, a in top_cities
        ],
        "recent": [
            {"city": r.city, "aqi": r.aqi, "lat": r.lat, "lon": r.lon,
             "timestamp": r.timestamp.isoformat() + "Z"}
            for r in recent
        ],
    }


# ─────────────────────────  WHITE-BOX MODEL EXPLAINABILITY  ─────────────────────────
#
# Endpoints below power the "Model Detail" drawer and the comparison panel
# in the admin dashboard. They answer judge-style questions like:
#   - What hyperparameters did you use?
#   - What does the prediction-vs-actual scatter look like?
#   - What's the per-AQI-category accuracy?
#   - Which feature drives the prediction the most?
#   - Why is KNN better than XGBoost here?
#
# All extras come from backend/notebooks/compute_model_extras.py, which writes
# <id>_extras.json files alongside the trained .joblib artefacts.

MODELS_DIR = Path(__file__).resolve().parents[1] / "models"

# Per-family qualitative descriptions used to build the "why" explanations.
FAMILY_NOTES = {
    "Gradient Boosting":
        "Sequentially refines the residuals of previous trees. Strong general-purpose "
        "baseline; handles non-linear feature interactions well but can be sensitive "
        "to noisy targets.",
    "Bagging Ensemble":
        "Averages many decorrelated trees built on bootstrapped samples. Robust to "
        "outliers and noise, often a top-3 finisher on tabular data.",
    "Linear":
        "Assumes a linear relationship between features and AQI. Fast and easy to "
        "interpret but limited when air-quality dynamics involve thresholds, "
        "inversions or non-linear weather coupling.",
    "Instance-Based":
        "Predicts using the K most similar historical hours from the training set. "
        "Excels when the same pollutant + weather combination repeats predictably "
        "(common in stable urban contexts).",
    "Deep Learning":
        "Universal function approximator. Needs more data than simple regression to "
        "outperform tree methods on small / mid tabular datasets.",
    "Unknown":
        "Generic regressor.",
}


import math


def _sanitize_for_json(obj):
    """Recursively replace NaN / +inf / -inf floats with None.

    Necessary because numpy / sklearn occasionally produce NaN (e.g. precision
    for an empty CPCB class) and Python's strict JSON serializer — which
    Starlette uses — refuses to emit those.
    """
    if isinstance(obj, float):
        if math.isnan(obj) or math.isinf(obj):
            return None
        return obj
    if isinstance(obj, dict):
        return {k: _sanitize_for_json(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_sanitize_for_json(v) for v in obj]
    return obj


def _load_extras(model_id: str) -> Optional[dict]:
    p = MODELS_DIR / f"{model_id}_extras.json"
    if not p.exists():
        return None
    try:
        return _sanitize_for_json(json.loads(p.read_text()))
    except Exception:
        return None


def _load_dataset_stats() -> dict:
    p = MODELS_DIR / "_dataset_stats.json"
    if not p.exists():
        return {}
    try:
        data = json.loads(p.read_text())
        # Drop the heavy correlation matrix from the default payload — it's
        # delivered separately via /admin/dataset.
        data.pop("feature_correlation", None)
        return data
    except Exception:
        return {}


def _explain_model(meta: dict, extras: dict, ranks: dict) -> dict:
    """Produce a structured 'why this model' explanation grounded in metrics."""
    label   = meta.get("label", meta.get("id"))
    family  = meta.get("family", "Unknown")
    rmse    = meta.get("rmse")
    r2      = meta.get("r2")
    mae     = meta.get("mae")

    rank_rmse = ranks["rmse"].get(meta["id"])
    rank_r2   = ranks["r2"].get(meta["id"])
    n_models  = ranks["count"]

    headline_bits = []
    if rank_rmse == 1:
        headline_bits.append(
            f"🏆 **Lowest RMSE** in the registry ({rmse:.2f}) — the most "
            f"accurate model on this dataset."
        )
    elif rank_rmse == 2:
        headline_bits.append(
            f"🥈 Second-lowest RMSE ({rmse:.2f}); within a hair of the leader."
        )
    elif rank_rmse == n_models:
        headline_bits.append(
            f"⚠️ **Highest RMSE** in the registry ({rmse:.2f}) — typically the "
            f"weakest performer here."
        )
    else:
        headline_bits.append(
            f"Mid-pack on RMSE ({rmse:.2f}, rank {rank_rmse}/{n_models})."
        )

    if r2 is not None:
        if r2 >= 0.85:
            headline_bits.append(
                f"R² = {r2:.3f} — explains over 85% of the variance, very strong."
            )
        elif r2 >= 0.80:
            headline_bits.append(
                f"R² = {r2:.3f} — explains the majority of variance, solid."
            )
        elif r2 >= 0.70:
            headline_bits.append(
                f"R² = {r2:.3f} — captures the broad trend but misses fine "
                f"variations."
            )
        else:
            headline_bits.append(
                f"R² = {r2:.3f} — leaves a lot of variance unexplained; "
                f"underfits the problem."
            )

    family_note = FAMILY_NOTES.get(family, FAMILY_NOTES["Unknown"])

    # Per-category accuracy summary
    cat_summary = None
    if extras and extras.get("category_metrics"):
        good_cats = [c for c in extras["category_metrics"]
                     if c["support"] > 0 and c["f1"] >= 0.7]
        weak_cats = [c for c in extras["category_metrics"]
                     if c["support"] > 0 and c["f1"] < 0.4]
        if good_cats:
            cat_summary = "Reliable on: " + ", ".join(c["category"] for c in good_cats)
        if weak_cats:
            extra = " Weak on: " + ", ".join(c["category"] for c in weak_cats)
            cat_summary = (cat_summary or "") + extra

    # Top feature insight
    top_feature_note = None
    if extras and extras.get("feature_importance"):
        ranked = sorted(extras["feature_importance"],
                        key=lambda f: f["importance"], reverse=True)
        if ranked:
            top = ranked[0]
            pct = round(top["importance"] * 100)
            top_feature_note = (
                f"Top feature: **{top['feature']}** ({pct}% of total importance). "
            )

    return {
        "headline": " ".join(headline_bits),
        "family_note": family_note,
        "category_summary": cat_summary,
        "feature_note": top_feature_note,
        "rank_rmse": rank_rmse,
        "rank_r2": rank_r2,
        "rank_total": n_models,
    }


def _build_ranks(models: list[dict]) -> dict:
    """Compute 1-based rank for every model on RMSE (asc) and R² (desc)."""
    base = [m for m in models if m.get("rmse") is not None]
    by_rmse = sorted(base, key=lambda m: m["rmse"])
    by_r2 = sorted([m for m in base if m.get("r2") is not None],
                   key=lambda m: m["r2"], reverse=True)
    return {
        "rmse":  {m["id"]: i + 1 for i, m in enumerate(by_rmse)},
        "r2":    {m["id"]: i + 1 for i, m in enumerate(by_r2)},
        "count": len(base),
    }


@router.get("/admin/models/{model_id}/details", tags=["Admin"])
def model_details(model_id: str, session: dict = Depends(require_admin)):
    """Full white-box detail for a single model.

    Combines the base registry metadata (rmse / mae / r2 / family / trained_at)
    with the extras computed by compute_model_extras.py:
      - hyperparameters
      - prediction-vs-actual sample
      - feature importance
      - confusion matrix on CPCB AQI categories
      - per-category precision / recall / f1 / support
      - a structured "why this model" explanation
    """
    reg = model_registry.registry()
    models = reg.list_models()
    meta = next((m for m in models if m["id"] == model_id), None)
    if meta is None:
        raise HTTPException(status_code=404, detail=f"Unknown model: {model_id}")

    extras = _load_extras(model_id)
    ranks = _build_ranks(models)
    explanation = _explain_model(meta, extras or {}, ranks)

    # Sanitize the full payload — meta (from <id>.json) or computed values
    # may also carry NaN/inf if anything upstream used numpy.
    return _sanitize_for_json({
        "id": model_id,
        "active": (reg.get_active() == model_id),
        "meta": meta,
        "extras": extras,
        "explanation": explanation,
    })


@router.get("/admin/models/comparison", tags=["Admin"])
def models_comparison(session: dict = Depends(require_admin)):
    """Side-by-side ranking + plain-English winner/loser analysis."""
    reg = model_registry.registry()
    models = reg.list_models()
    ranks = _build_ranks(models)

    base = [m for m in models if m.get("rmse") is not None]
    if not base:
        return {"models": [], "verdict": None}

    rmse_sorted = sorted(base, key=lambda m: m["rmse"])
    r2_sorted   = sorted([m for m in base if m.get("r2") is not None],
                         key=lambda m: m["r2"], reverse=True)

    leader = rmse_sorted[0]
    runner_up = rmse_sorted[1] if len(rmse_sorted) > 1 else None
    weakest = rmse_sorted[-1]

    bullets = []
    if leader and runner_up:
        gap = runner_up["rmse"] - leader["rmse"]
        gap_pct = (gap / runner_up["rmse"]) * 100
        bullets.append(
            f"**{leader['label']}** wins on RMSE ({leader['rmse']:.2f}), beating "
            f"{runner_up['label']} by {gap:.2f} ({gap_pct:.1f}%). "
            f"{FAMILY_NOTES.get(leader['family'], '')}"
        )
    if weakest and weakest['id'] != leader['id']:
        diff = weakest["rmse"] - leader["rmse"]
        diff_pct = (diff / leader["rmse"]) * 100
        bullets.append(
            f"**{weakest['label']}** trails the leader by {diff:.2f} RMSE "
            f"({diff_pct:.1f}% worse). "
            f"{FAMILY_NOTES.get(weakest['family'], '')}"
        )

    rows = []
    for m in models:
        rows.append({
            "id": m["id"],
            "label": m["label"],
            "family": m["family"],
            "rmse": m.get("rmse"),
            "mae": m.get("mae"),
            "r2": m.get("r2"),
            "rank_rmse": ranks["rmse"].get(m["id"]),
            "rank_r2": ranks["r2"].get(m["id"]),
            "active": (reg.get_active() == m["id"]),
        })

    return _sanitize_for_json({
        "active": reg.get_active(),
        "ranking_by_rmse": [m["id"] for m in rmse_sorted],
        "ranking_by_r2":   [m["id"] for m in r2_sorted],
        "models": rows,
        "verdict": {
            "leader": leader["id"],
            "weakest": weakest["id"],
            "narrative": bullets,
        },
    })


@router.get("/admin/dataset", tags=["Admin"])
def dataset_overview(session: dict = Depends(require_admin)):
    """Training dataset statistics + feature correlation matrix.

    Powers the 'Dataset' panel on the admin dashboard.
    """
    p = MODELS_DIR / "_dataset_stats.json"
    if not p.exists():
        raise HTTPException(
            status_code=404,
            detail="Dataset stats not computed yet. Run "
                   "`python notebooks/compute_model_extras.py` from backend/."
        )
    try:
        return _sanitize_for_json(json.loads(p.read_text()))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Could not read stats: {e}")
