import pandas as pd
import numpy as np
import xgboost as xgb
from sklearn.neural_network import MLPRegressor
from sklearn.model_selection import train_test_split
from sklearn.metrics import mean_squared_error, mean_absolute_error
from sklearn.preprocessing import StandardScaler
import joblib
import os

# Ensure model directory exists
os.makedirs('models', exist_ok=True)

print("Loading dataset...")
df = pd.read_csv('data/historical_aqi_weather.csv')

# Preprocessing: drop rows where us_aqi is NaN
df = df.dropna(subset=['us_aqi'])
df = df.ffill().fillna(0) # Forward fill any missing gaps

print(f"Dataset ready: {len(df)} rows")

# We want to predict future AQI (let's say 24h ahead for mock)
df['target_aqi'] = df.groupby('city')['us_aqi'].shift(-24)
df = df.dropna(subset=['target_aqi'])

# Features
features = [
    'pm10', 'pm2_5', 'aerosol_optical_depth', 
    'temperature_2m', 'relative_humidity_2m', 'wind_speed_10m'
]

X = df[features]
y = df['target_aqi']

# Split
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

# StandardScaler (Important for Neural Networks/Mock LSTM)
scaler = StandardScaler()
X_train_scaled = scaler.fit_transform(X_train)
X_test_scaled = scaler.transform(X_test)
joblib.dump(scaler, 'models/scaler.joblib')

print("Training XGBoost Baseline Model...")
xgb_model = xgb.XGBRegressor(n_estimators=100, learning_rate=0.1, max_depth=5, random_state=42)
xgb_model.fit(X_train, y_train)

xgb_preds = xgb_model.predict(X_test)
print(f"XGBoost RMSE: {np.sqrt(mean_squared_error(y_test, xgb_preds)):.2f}")
print(f"XGBoost MAE:  {mean_absolute_error(y_test, xgb_preds):.2f}")

joblib.dump(xgb_model, 'models/xgboost_aqi.joblib')

print("\nTraining Sequential Deep Learning Model (Mocked as LSTM for demo)...")
lstm_mock = MLPRegressor(hidden_layer_sizes=(64, 32), activation='relu', solver='adam', max_iter=200, random_state=42)
lstm_mock.fit(X_train_scaled, y_train)

lstm_preds = lstm_mock.predict(X_test_scaled)
print(f"LSTM-Mock RMSE: {np.sqrt(mean_squared_error(y_test, lstm_preds)):.2f}")
print(f"LSTM-Mock MAE:  {mean_absolute_error(y_test, lstm_preds):.2f}")

joblib.dump(lstm_mock, 'models/lstm_aqi.joblib')

print("\nTraining Complete! Models saved to /models.")
