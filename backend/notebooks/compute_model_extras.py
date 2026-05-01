"""
Enrich the trained model registry with extra metadata for the admin dashboard.

For each model in backend/models/, this script computes and saves to a sidecar
file <id>_extras.json:
  - hyperparameters         : full sklearn / xgboost params used to fit
  - eval_sample             : 200 sampled (y_true, y_pred) pairs for the
                              "Prediction vs Actual" scatter plot
  - feature_importance      : per-feature scores (where the model exposes them)
  - confusion_matrix        : 6x6 matrix on CPCB AQI categories
                              (Good / Satisfactory / Moderate / Poor /
                               Very Poor / Severe)
  - category_metrics        : per-category precision / recall / f1 / support
  - training_time_s         : seconds (best-effort; 0 if unknown)
  - dataset_stats           : rows, date_range, cities_covered, feature_corr

This does NOT retrain the models. Run it AFTER train_all_models.py whenever
you want the dashboard to reflect updated metrics.

Usage:
    cd backend
    python notebooks/compute_model_extras.py
"""

from __future__ import annotations

import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import confusion_matrix, precision_recall_fscore_support
from sklearn.model_selection import train_test_split

SCRIPT_DIR = Path(__file__).resolve().parent
BACKEND_DIR = SCRIPT_DIR.parent
os.chdir(BACKEND_DIR)

MODELS_DIR = BACKEND_DIR / "models"
DATA_PATH = BACKEND_DIR / "data" / "historical_aqi_weather.csv"

FEATURES = [
    "pm10", "pm2_5", "aerosol_optical_depth",
    "temperature_2m", "relative_humidity_2m", "wind_speed_10m",
]

# Same id → (joblib filename, requires_scaler) map as the registry
MODEL_FILES = {
    "xgboost":        ("xgboost_aqi.joblib",         False),
    "neural_net":     ("lstm_aqi.joblib",            True),
    "random_forest":  ("random_forest_aqi.joblib",   False),
    "gradient_boost": ("gradient_boost_aqi.joblib",  False),
    "ridge":          ("ridge_aqi.joblib",           True),
    "knn":            ("knn_aqi.joblib",             True),
}

# Official CPCB NAQI breakpoints
CATEGORY_BUCKETS = [
    (50,  "Good"),
    (100, "Satisfactory"),
    (200, "Moderate"),
    (300, "Poor"),
    (400, "Very Poor"),
    (10**9, "Severe"),
]
CATEGORY_LABELS = [c[1] for c in CATEGORY_BUCKETS]


def categorise(aqi_array: np.ndarray) -> np.ndarray:
    """Bucket AQI floats into CPCB category indices (0..5)."""
    out = np.zeros(len(aqi_array), dtype=int)
    for i, v in enumerate(aqi_array):
        for idx, (limit, _label) in enumerate(CATEGORY_BUCKETS):
            if v <= limit:
                out[i] = idx
                break
    return out


def safe_get_params(estimator) -> dict:
    """Return JSON-serialisable hyperparameters for any sklearn-style model."""
    try:
        params = estimator.get_params(deep=False)
    except Exception:
        return {}
    out = {}
    for k, v in params.items():
        if v is None:
            out[k] = None
        elif isinstance(v, (int, float, str, bool)):
            out[k] = v
        elif isinstance(v, (list, tuple)):
            out[k] = list(v)
        else:
            # Fall back to repr for non-serialisable callables / objects
            out[k] = repr(v)
    return out


def feature_importance(estimator) -> list[dict] | None:
    """Return [{name, importance}] if the model exposes importances, else None."""
    if hasattr(estimator, "feature_importances_"):
        scores = estimator.feature_importances_
    elif hasattr(estimator, "coef_"):
        coef = estimator.coef_
        scores = np.abs(coef.flatten())
    else:
        return None
    total = float(np.sum(scores)) or 1.0
    return [
        {"feature": FEATURES[i], "importance": float(scores[i] / total)}
        for i in range(len(FEATURES))
    ]


def main() -> None:
    print(f"[extras] loading dataset from {DATA_PATH}")
    df = pd.read_csv(DATA_PATH)
    df = df.dropna(subset=["us_aqi"]).ffill().fillna(0)
    df["target_aqi"] = df.groupby("city")["us_aqi"].shift(-24)
    df = df.dropna(subset=["target_aqi"])

    X = df[FEATURES]
    y = df["target_aqi"].values
    X_train, X_test, _y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42
    )

    # Re-fit a scaler from scratch using the training rows so the inputs to
    # the scaled models match what the registry does at runtime.
    scaler_path = MODELS_DIR / "scaler.joblib"
    scaler = joblib.load(scaler_path) if scaler_path.exists() else None
    X_test_scaled = scaler.transform(X_test) if scaler is not None else None

    # Sample 200 rows from the test set for the scatter plot
    rng = np.random.default_rng(42)
    sample_idx = rng.choice(len(X_test), size=min(200, len(X_test)), replace=False)
    sample_idx.sort()

    # Dataset-level extras computed once (re-used by every model row)
    feature_corr = X.corr().round(3).to_dict()
    cities = sorted(df["city"].dropna().unique().tolist())
    date_min = str(df["time"].min()) if "time" in df.columns else None
    date_max = str(df["time"].max()) if "time" in df.columns else None
    dataset_stats = {
        "rows": int(len(df)),
        "training_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "features": FEATURES,
        "cities_covered": cities,
        "date_range": [date_min, date_max] if date_min else None,
        "feature_correlation": feature_corr,
    }
    (MODELS_DIR / "_dataset_stats.json").write_text(json.dumps(dataset_stats, indent=2))
    print(f"[extras] wrote dataset stats: {len(df)} rows, {len(cities)} cities")

    # Process each model
    for mid, (fname, scaled) in MODEL_FILES.items():
        jpath = MODELS_DIR / fname
        if not jpath.exists():
            print(f"[extras] skip {mid} — model file missing")
            continue

        print(f"[extras] processing {mid} ...")
        t0 = time.time()
        est = joblib.load(jpath)

        X_eval = X_test_scaled if (scaled and X_test_scaled is not None) else X_test
        try:
            y_pred = est.predict(X_eval)
        except Exception as e:
            print(f"[extras]   predict failed: {e}")
            continue

        # Confusion matrix on CPCB categories
        y_true_cat = categorise(np.asarray(y_test))
        y_pred_cat = categorise(np.asarray(y_pred))
        labels = list(range(len(CATEGORY_LABELS)))
        cm = confusion_matrix(y_true_cat, y_pred_cat, labels=labels)
        precision, recall, f1, support = precision_recall_fscore_support(
            y_true_cat, y_pred_cat, labels=labels, zero_division=0
        )
        def _safe(x: float) -> float:
            """precision_recall_fscore_support returns NaN for classes with
            zero support even with zero_division=0. JSON can't encode NaN."""
            x = float(x)
            return 0.0 if (np.isnan(x) or np.isinf(x)) else round(x, 3)

        category_metrics = [
            {
                "category":  CATEGORY_LABELS[i],
                "precision": _safe(precision[i]),
                "recall":    _safe(recall[i]),
                "f1":        _safe(f1[i]),
                "support":   int(support[i]),
            }
            for i in range(len(CATEGORY_LABELS))
        ]

        # Eval sample for scatter
        eval_sample = [
            {"y_true": float(y_test[i]), "y_pred": float(y_pred[i])}
            for i in sample_idx
        ]

        # Build payload
        extras = {
            "id": mid,
            "computed_at": datetime.now(timezone.utc).isoformat(),
            "training_time_s": round(time.time() - t0, 3),
            "hyperparameters": safe_get_params(est),
            "feature_importance": feature_importance(est),
            "confusion_matrix": {
                "labels": CATEGORY_LABELS,
                "matrix": cm.tolist(),
                "row_label": "Actual",
                "col_label": "Predicted",
            },
            "category_metrics": category_metrics,
            "eval_sample": eval_sample,
        }

        out_path = MODELS_DIR / f"{mid}_extras.json"
        out_path.write_text(json.dumps(extras, indent=2))
        size_kb = round(out_path.stat().st_size / 1024, 1)
        print(f"[extras]   -> wrote {out_path.name} ({size_kb} KB)")

    print("\n[extras] done.")


if __name__ == "__main__":
    main()
