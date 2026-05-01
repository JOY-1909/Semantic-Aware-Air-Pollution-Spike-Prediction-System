import requests
import pandas as pd
import time
import os

# Create data directory if not exists
os.makedirs('data', exist_ok=True)

CITIES = {
    "Delhi": {"lat": 28.6139, "lon": 77.2090},
    "Mumbai": {"lat": 19.0760, "lon": 72.8777},
    "Bengaluru": {"lat": 12.9716, "lon": 77.5946},
    "Chennai": {"lat": 13.0827, "lon": 80.2707},
    "Kolkata": {"lat": 22.5726, "lon": 88.3639}
}

START_DATE = "2023-01-01"
END_DATE = "2024-03-01"

def fetch_data():
    all_data = []
    
    for city, coords in CITIES.items():
        print(f"Fetching data for {city}...")
        
        # 1. Fetch Air Quality Data
        aqi_url = "https://air-quality-api.open-meteo.com/v1/air-quality"
        aqi_params = {
            "latitude": coords["lat"],
            "longitude": coords["lon"],
            "start_date": START_DATE,
            "end_date": END_DATE,
            "hourly": "pm10,pm2_5,aerosol_optical_depth,us_aqi"
        }
        
        # 2. Fetch Weather Data
        weather_url = "https://archive-api.open-meteo.com/v1/archive"
        weather_params = {
            "latitude": coords["lat"],
            "longitude": coords["lon"],
            "start_date": START_DATE,
            "end_date": END_DATE,
            "hourly": "temperature_2m,relative_humidity_2m,wind_speed_10m"
        }
        
        try:
            aqi_req = requests.get(aqi_url, params=aqi_params)
            weather_req = requests.get(weather_url, params=weather_params)
            
            aqi_data = aqi_req.json()
            weather_data = weather_req.json()
            
            if "hourly" not in aqi_data or "hourly" not in weather_data:
                print(f"Unexpected response for {city}: AQI Keys: {aqi_data.keys()}, Weather Keys: {weather_data.keys()}")
                continue
            
            # Combine
            df_aqi = pd.DataFrame(aqi_data["hourly"])
            df_weather = pd.DataFrame(weather_data["hourly"])
            
            df = pd.merge(df_aqi, df_weather, on="time")
            df["city"] = city
            all_data.append(df)
            
            time.sleep(1) # Be nice to the API
        except Exception as e:
            print(f"Error fetching for {city}: {e}")
            
    if all_data:
        final_df = pd.concat(all_data, ignore_index=True)
        final_df.to_csv("data/historical_aqi_weather.csv", index=False)
        print("Data fetched and saved to data/historical_aqi_weather.csv")
        print(f"Total rows: {len(final_df)}")
        return final_df

if __name__ == "__main__":
    fetch_data()
