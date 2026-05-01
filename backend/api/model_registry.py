"""
ML Model Registry — production-grade champion/challenger pattern.

Loads every model in backend/models/ at startup along with its metadata
sidecar (.json file with RMSE/MAE/R2/training_size/etc), then serves
predictions on demand:

  - Each model implements the same `predict(features_dict) -> float` interface,
    transparently scaling inputs for models that need it.
  - The "active" model is the one /aqi/predict treats as the primary
    response. All other models still run (in shadow mode) so the admin
    dashboard can compare them.
  - Active model is persisted in models/_active.json so it survives restart.
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Optional

import joblib
import numpy as np

MODELS_DIR = Path(__file__).resolve().parents[1] / "models"
ACTIVE_FILE = MODELS_DIR / "_active.json"
DEFAULT_ACTIVE = "xgboost"

FEATURE_ORDER = [
    "pm10", "pm2_5", "aerosol_optical_depth",
    "temperature_2m", "relative_humidity_2m", "wind_speed_10m",
]

# id  ->  (joblib filename, requires_scaler)
MODEL_FILES = {
    "xgboost":        ("xgboost_aqi.joblib",         False),
    "neural_net":     ("lstm_aqi.joblib",            True),
    "random_forest":  ("random_forest_aqi.joblib",   False),
    "gradient_boost": ("gradient_boost_aqi.joblib",  False),
    "ridge":          ("ridge_aqi.joblib",           True),
    "knn":            ("knn_aqi.joblib",             True),
}


class ModelRegistry:
    def __init__(self) -> None:
        self._models: dict[str, dict] = {}     # id -> {"estimator", "meta"}
        self._scaler = None
        self._active: str = DEFAULT_ACTIVE
        self._lock = threading.Lock()
        self._loaded = False

    # ─────────────────────────  LOAD  ─────────────────────────

    def load(self) -> None:
        with self._lock:
            if self._loaded:
                return

            scaler_path = MODELS_DIR / "scaler.joblib"
            if scaler_path.exists():
                try:
                    self._scaler = joblib.load(scaler_path)
                except Exception as e:
                    print(f"[registry] scaler load failed: {e}")

            for mid, (fname, _) in MODEL_FILES.items():
                jpath = MODELS_DIR / fname
                meta_path = MODELS_DIR / f"{mid}.json"
                if not jpath.exists():
                    continue
                try:
                    est = joblib.load(jpath)
                    meta = self._read_meta(meta_path, mid)
                    self._models[mid] = {"estimator": est, "meta": meta}
                except Exception as e:
                    print(f"[registry] failed to load {mid}: {e}")

            # Restore last-active selection from disk
            if ACTIVE_FILE.exists():
                try:
                    saved = json.loads(ACTIVE_FILE.read_text()).get("active")
                    if saved and saved in self._models:
                        self._active = saved
                except Exception:
                    pass

            self._loaded = True
            print(f"[registry] loaded {len(self._models)} models; active={self._active}")

    @staticmethod
    def _read_meta(path: Path, mid: str) -> dict:
        if path.exists():
            try:
                return json.loads(path.read_text())
            except Exception:
                pass
        return {"id": mid, "label": mid.title(), "family": "Unknown",
                "scaled": False, "rmse": None, "mae": None, "r2": None}

    # ─────────────────────────  PUBLIC API  ─────────────────────────

    def list_models(self) -> list[dict]:
        out = []
        for mid, info in self._models.items():
            out.append({**info["meta"], "id": mid, "available": True})
        return out

    def get_active(self) -> str:
        return self._active

    def set_active(self, model_id: str) -> bool:
        if model_id not in self._models:
            return False
        with self._lock:
            self._active = model_id
            try:
                ACTIVE_FILE.write_text(json.dumps({"active": model_id}))
            except Exception:
                pass
        return True

    def predict_one(self, model_id: str, features: dict) -> Optional[float]:
        """Predict using a specific model. Returns None if model unavailable."""
        info = self._models.get(model_id)
        if not info:
            return None
        return self._predict(info, features)

    def predict_all(self, features: dict) -> dict[str, Optional[float]]:
        """Run every loaded model, return id → prediction."""
        out: dict[str, Optional[float]] = {}
        for mid, info in self._models.items():
            try:
                out[mid] = self._predict(info, features)
            except Exception as e:
                print(f"[registry] {mid} predict failed: {e}")
                out[mid] = None
        return out

    # ─────────────────────────  INTERNAL  ─────────────────────────

    def _predict(self, info: dict, features: dict) -> float:
        vec = np.array([[features.get(f, 0) or 0 for f in FEATURE_ORDER]])
        scaled = info["meta"].get("scaled", False)
        if scaled and self._scaler is not None:
            vec = self._scaler.transform(vec)
        return float(info["estimator"].predict(vec)[0])


# Module-level singleton
_REGISTRY: Optional[ModelRegistry] = None


def registry() -> ModelRegistry:
    global _REGISTRY
    if _REGISTRY is None:
        _REGISTRY = ModelRegistry()
        _REGISTRY.load()
    return _REGISTRY
