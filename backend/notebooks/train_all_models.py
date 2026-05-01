"""
Train the full model registry on the historical Open-Meteo dataset.

Models trained:
  - XGBoost                (gradient boosting)
  - MLP / Neural Net       (multi-layer perceptron, scaled inputs)
  - Random Forest          (bagging ensemble)
  - Gradient Boosting      (sklearn GBR — different family from XGBoost)
  - Ridge Regression       (linear baseline with L2)
  - KNN Regressor          (instance-based)

For each model we save:
  - the fitted estimator              -> models/<id>.joblib
  - a JSON metadata sidecar           -> models/<id>.json
    {id, label, family, rmse, mae, r2, trained_at, training_size}

The "ensemble" model isn't a separate joblib — it's computed at runtime
in the registry as a weighted average of the others (weights = 1 / RMSE).
"""

import json
import os
from datetime import datetime, timezone

import joblib
import numpy as np
import pandas as pd
import xgboost as xgb
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.neighbors import KNeighborsRegressor
from sklearn.neural_network import MLPRegressor
from sklearn.preprocessing import StandardScaler

# Always run this script from the backend/ folder so paths resolve correctly.
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
os.chdir(BACKEND_DIR)

os.makedirs("models", exist_ok=True)

print("Loading dataset…")
df = pd.read_csv("data/historical_aqi_weather.csv")
df = df.dropna(subset=["us_aqi"]).ffill().fillna(0)
df["target_aqi"] = df.groupby("city")["us_aqi"].shift(-24)
df = df.dropna(subset=["target_aqi"])
print(f"Dataset ready: {len(df)} rows")

FEATURES = [
    "pm10", "pm2_5", "aerosol_optical_depth",
    "temperature_2m", "relative_humidity_2m", "wind_speed_10m",
]
X = df[FEATURES]
y = df["target_aqi"]

X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

scaler = StandardScaler()
X_train_scaled = scaler.fit_transform(X_train)
X_test_scaled = scaler.transform(X_test)
joblib.dump(scaler, "models/scaler.joblib")


def evaluate(y_true, y_pred):
    return {
        "rmse": float(np.sqrt(mean_squared_error(y_true, y_pred))),
        "mae":  float(mean_absolute_error(y_true, y_pred)),
        "r2":   float(r2_score(y_true, y_pred)),
    }


def save_meta(model_id, label, family, scaled, metrics):
    meta = {
        "id": model_id,
        "label": label,
        "family": family,
        "scaled": scaled,                      # whether the model needs scaled inputs
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "training_size": len(X_train),
        **metrics,
    }
    with open(f"models/{model_id}.json", "w") as f:
        json.dump(meta, f, indent=2)
    print(f"  -> RMSE {metrics['rmse']:.2f}  MAE {metrics['mae']:.2f}  R2 {metrics['r2']:.3f}")


# ─── XGBoost ─────────────────────────────────────────────────────────────────
print("\n[1/6] XGBoost (gradient boosting, native)")
m = xgb.XGBRegressor(n_estimators=200, learning_rate=0.08, max_depth=5, random_state=42)
m.fit(X_train, y_train)
joblib.dump(m, "models/xgboost_aqi.joblib")
save_meta("xgboost", "XGBoost", "Gradient Boosting", False, evaluate(y_test, m.predict(X_test)))

# ─── MLP (neural net) ────────────────────────────────────────────────────────
print("\n[2/6] Neural Net (MLP, 64-32, scaled)")
m = MLPRegressor(hidden_layer_sizes=(64, 32), activation="relu", solver="adam",
                 max_iter=300, random_state=42, early_stopping=True)
m.fit(X_train_scaled, y_train)
joblib.dump(m, "models/lstm_aqi.joblib")  # legacy filename — frontend still calls it lstm
save_meta("neural_net", "Neural Net", "Deep Learning", True, evaluate(y_test, m.predict(X_test_scaled)))

# ─── Random Forest ───────────────────────────────────────────────────────────
print("\n[3/6] Random Forest (200 trees)")
m = RandomForestRegressor(n_estimators=200, max_depth=12, random_state=42, n_jobs=-1)
m.fit(X_train, y_train)
joblib.dump(m, "models/random_forest_aqi.joblib")
save_meta("random_forest", "Random Forest", "Bagging Ensemble", False,
          evaluate(y_test, m.predict(X_test)))

# ─── Gradient Boosting (sklearn) ────────────────────────────────────────────
print("\n[4/6] Gradient Boosting (sklearn)")
m = GradientBoostingRegressor(n_estimators=200, learning_rate=0.08, max_depth=4, random_state=42)
m.fit(X_train, y_train)
joblib.dump(m, "models/gradient_boost_aqi.joblib")
save_meta("gradient_boost", "Gradient Boost", "Gradient Boosting", False,
          evaluate(y_test, m.predict(X_test)))

# ─── Ridge ──────────────────────────────────────────────────────────────────
print("\n[5/6] Ridge Regression (linear baseline)")
m = Ridge(alpha=1.0, random_state=42)
m.fit(X_train_scaled, y_train)
joblib.dump(m, "models/ridge_aqi.joblib")
save_meta("ridge", "Ridge Regression", "Linear", True, evaluate(y_test, m.predict(X_test_scaled)))

# ─── KNN ────────────────────────────────────────────────────────────────────
print("\n[6/6] K-Nearest Neighbors (k=12, scaled)")
m = KNeighborsRegressor(n_neighbors=12, weights="distance", n_jobs=-1)
m.fit(X_train_scaled, y_train)
joblib.dump(m, "models/knn_aqi.joblib")
save_meta("knn", "K-Nearest Neighbors", "Instance-Based", True, evaluate(y_test, m.predict(X_test_scaled)))

print("\n[OK] All models saved to backend/models/")
print("Run `python -m uvicorn api.main:app --port 8001 --host 0.0.0.0 --app-dir backend` to load the registry.")
