import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { LinearGradient } from "expo-linear-gradient";
import * as Location from "expo-location";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Dimensions,
  ImageBackground,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";
import { LineChart } from "react-native-chart-kit";
import { ENDPOINTS, API_HOST_INFO } from "../../constants/API";
import { cachedFetch } from "../../constants/cache";
import AskTheAir from "../../components/AskTheAir";
import WeatherAnimation from "../../components/WeatherAnimation";
import NotificationBanner from "../../components/NotificationBanner";
import LifestyleTips from "../../components/LifestyleTips";
import StatsGrid from "../../components/StatsGrid";
import SunTimeline from "../../components/SunTimeline";
import {
  saveLastLocation,
  refreshRealtimeIfEnabled,
  maybeFireSevereAlert,
  reconcileSchedules,
} from "../../utils/notifications";
import { pushWidgetSnapshot } from "../../widgets/update";


// Open-Meteo API - Free, no API key required!
const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const REVERSE_GEOCODING_URL = "https://nominatim.openstreetmap.org/reverse";
const WEATHER_URL = "https://api.open-meteo.com/v1/forecast";
const AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";

type HourlyForecast = {
  time: string;
  temp: number;
  weatherCode: number;
  isDay: boolean;
};

type DailyForecast = {
  date: string;
  maxTemp: number;
  minTemp: number;
  weatherCode: number;
};

type HourlyAqi = {
  time: string;
  aqi: number;
  pm25: number;
};

type MLData = {
  forecast_24h: {
    xgboost: number;
    lstm: number;
    all_models?: Record<string, number | null>;
    active_model?: string;
    active_label?: string;
    active_family?: string;
    active_rmse?: number | null;
    active_prediction?: number | null;
  };
  features_used: Record<string, number>;
  feature_impact?: Array<{ name: string, impact: number, color: string }>;
  cpcb?: {
    cpcb_aqi: number;
    category: string;
    color: string;
    dominant_pollutant: string;
    sub_indices?: Record<string, number>;
  };
  confidence?: {
    xgboost: { range_low: number; range_high: number; uncertainty_pct: number; score: number };
    lstm: { range_low: number; range_high: number; uncertainty_pct: number; score: number };
    active?: { range_low: number; range_high: number; uncertainty_pct: number; score: number } | null;
    horizon_hours: number;
    methodology: string;
  };
};

type AlertItem = {
  level: 'warning' | 'alert' | 'emergency';
  title: string;
  city: string;
  aqi: number;
  category: string;
  color: string;
  dominant_pollutant: string;
  message: string;
};

type ForecastDay = {
  date: string;
  peak_aqi: number;
  avg_aqi: number;
  peak_category: string;
  peak_color: string;
  avg_category: string;
  avg_color: string;
  peak_hour: string;
};

type BestWindow = {
  start_label: string;
  end_label: string;
  duration_hours: number;
  avg_aqi: number;
  category: string;
  color: string;
};

type WeatherData = {
  name: string;
  temp: number;
  feelsLike: number;
  humidity: number;
  pressure: number;
  windSpeed: number;
  visibility: number;
  weatherCode: number;
  uvIndex: number;
  timezone: string;
  isDay: boolean;
  localTime: string;
  sunrise: string;
  sunset: string;
  aqi: number | null;
  pm25: number | null;
  pm10: number | null;
  co: number | null;
  no2: number | null;
  so2: number | null;
  hourlyForecast: HourlyForecast[];
  dailyForecast: DailyForecast[];
  hourlyAqi: HourlyAqi[];
};

// CPCB National Air Quality Index categories (India)
// Reference: https://cpcb.nic.in/National-Air-Quality-Index/
const getAqiInfo = (aqi: number | null) => {
  if (aqi === null) return { label: "N/A", color: "#A0AEC0" };
  if (aqi <= 50)  return { label: "Good",         color: "#009966" };
  if (aqi <= 100) return { label: "Satisfactory", color: "#A3C853" };
  if (aqi <= 200) return { label: "Moderate",     color: "#FF9933" };
  if (aqi <= 300) return { label: "Poor",         color: "#FF0000" };
  if (aqi <= 400) return { label: "Very Poor",    color: "#990033" };
  return                  { label: "Severe",      color: "#660000" };
};

// Map weather codes to descriptions, icons, and backgrounds
const getWeatherInfo = (code: number, isDay: boolean = true) => {
  // Day/night image pairs — each weather family has both versions so the
  // background actually changes between noon and midnight.
  const IMG = {
    clearDay:    "https://images.unsplash.com/photo-1601297183305-6df142704ea2?w=800",
    clearNight:  "https://images.unsplash.com/photo-1532978879514-6cbe2c9b8e0a?w=800",
    cloudyDay:   "https://images.unsplash.com/photo-1534088568595-a066f410bcda?w=800",
    cloudyNight: "https://images.unsplash.com/photo-1419242902214-272b3f66ee7a?w=800",
    fogDay:      "https://images.unsplash.com/photo-1487621167193-286a15127e3a?w=800",
    fogNight:    "https://images.unsplash.com/photo-1486184885347-1464b5f10296?w=800",
    rainDay:     "https://images.unsplash.com/photo-1534274988757-a28bf1a57c17?w=800",
    rainNight:   "https://images.unsplash.com/photo-1431440869543-efaf3388c585?w=800",
    snowDay:     "https://images.unsplash.com/photo-1491002052546-bf38f186af56?w=800",
    snowNight:   "https://images.unsplash.com/photo-1506260408121-e353d10b87c7?w=800",
    stormy:      "https://images.unsplash.com/photo-1605727216801-e27ce1d0cc28?w=800",
  };

  // Day / night gradient palettes by weather family
  const BG = {
    clearDay:    ["#4facfe", "#00f2fe"],
    clearNight:  ["#0f0c29", "#302b63", "#24243e"],
    partlyDay:   ["#89f7fe", "#66a6ff"],
    partlyNight: ["#141e30", "#243b55"],
    overcastDay: ["#bdc3c7", "#606c88"],
    overcastNight: ["#1c2541", "#3a506b"],
    fogDay:      ["#757f9a", "#d7dde8"],
    fogNight:    ["#2c3e50", "#4ca1af"],
    drizzleDay:  ["#373b44", "#4286f4"],
    drizzleNight: ["#0f2027", "#203a43"],
    rainDay:     ["#0f2027", "#203a43", "#2c5364"],
    rainNight:   ["#000046", "#1CB5E0"],
    snowDay:     ["#e6dada", "#274046"],
    snowNight:   ["#1c2541", "#3a506b"],
    storm:       ["#0f0c29", "#302b63", "#24243e"], // already dark, same day/night
  };

  const weatherMap: Record<number, { description: string; icon: string; bg: string[]; image: string }> = {
    0: {
      description: "Clear sky",
      icon: isDay ? "sunny" : "moon",
      bg: isDay ? BG.clearDay : BG.clearNight,
      image: isDay ? IMG.clearDay : IMG.clearNight,
    },
    1: {
      description: "Mainly clear",
      icon: isDay ? "partly-sunny" : "cloudy-night",
      bg: isDay ? ["#667eea", "#764ba2"] : BG.partlyNight,
      image: isDay ? IMG.cloudyDay : IMG.clearNight,
    },
    2: {
      description: "Partly cloudy",
      icon: isDay ? "partly-sunny" : "cloudy-night",
      bg: isDay ? BG.partlyDay : BG.partlyNight,
      image: isDay ? IMG.cloudyDay : IMG.cloudyNight,
    },
    3: {
      description: "Overcast",
      icon: isDay ? "cloudy" : "cloudy-night",
      bg: isDay ? BG.overcastDay : BG.overcastNight,
      image: isDay ? IMG.cloudyDay : IMG.cloudyNight,
    },
    45: {
      description: "Foggy",
      icon: "cloudy",
      bg: isDay ? BG.fogDay : BG.fogNight,
      image: isDay ? IMG.fogDay : IMG.fogNight,
    },
    48: {
      description: "Rime fog",
      icon: "cloudy",
      bg: isDay ? BG.fogDay : BG.fogNight,
      image: isDay ? IMG.fogDay : IMG.fogNight,
    },
    51: {
      description: "Light drizzle",
      icon: "rainy",
      bg: isDay ? BG.drizzleDay : BG.drizzleNight,
      image: isDay ? IMG.rainDay : IMG.rainNight,
    },
    53: {
      description: "Drizzle",
      icon: "rainy",
      bg: isDay ? BG.drizzleDay : BG.drizzleNight,
      image: isDay ? IMG.rainDay : IMG.rainNight,
    },
    55: {
      description: "Dense drizzle",
      icon: "rainy",
      bg: isDay ? BG.drizzleDay : BG.drizzleNight,
      image: isDay ? IMG.rainDay : IMG.rainNight,
    },
    61: {
      description: "Slight rain",
      icon: "rainy",
      bg: isDay ? BG.rainDay : BG.rainNight,
      image: isDay ? IMG.rainDay : IMG.rainNight,
    },
    63: {
      description: "Moderate rain",
      icon: "rainy",
      bg: isDay ? BG.rainDay : BG.rainNight,
      image: isDay ? IMG.rainDay : IMG.rainNight,
    },
    65: {
      description: "Heavy rain",
      icon: "rainy",
      bg: isDay ? BG.rainDay : BG.rainNight,
      image: isDay ? IMG.rainDay : IMG.rainNight,
    },
    71: {
      description: "Slight snow",
      icon: "snow",
      bg: isDay ? BG.snowDay : BG.snowNight,
      image: isDay ? IMG.snowDay : IMG.snowNight,
    },
    73: {
      description: "Moderate snow",
      icon: "snow",
      bg: isDay ? BG.snowDay : BG.snowNight,
      image: isDay ? IMG.snowDay : IMG.snowNight,
    },
    75: {
      description: "Heavy snow",
      icon: "snow",
      bg: isDay ? BG.snowDay : BG.snowNight,
      image: isDay ? IMG.snowDay : IMG.snowNight,
    },
    80: {
      description: "Rain showers",
      icon: "rainy",
      bg: isDay ? BG.drizzleDay : BG.drizzleNight,
      image: isDay ? IMG.rainDay : IMG.rainNight,
    },
    81: {
      description: "Moderate showers",
      icon: "rainy",
      bg: isDay ? BG.drizzleDay : BG.drizzleNight,
      image: isDay ? IMG.rainDay : IMG.rainNight,
    },
    82: {
      description: "Violent showers",
      icon: "rainy",
      bg: isDay ? BG.rainDay : BG.rainNight,
      image: isDay ? IMG.rainDay : IMG.rainNight,
    },
    95: {
      description: "Thunderstorm",
      icon: "thunderstorm",
      bg: BG.storm,
      image: IMG.stormy,
    },
    96: {
      description: "Thunderstorm + hail",
      icon: "thunderstorm",
      bg: BG.storm,
      image: IMG.stormy,
    },
    99: {
      description: "Severe thunderstorm",
      icon: "thunderstorm",
      bg: BG.storm,
      image: IMG.stormy,
    },
  };
  return weatherMap[code] || {
    description: "Unknown",
    icon: isDay ? "partly-sunny" : "cloudy-night",
    bg: isDay ? BG.clearDay : BG.clearNight,
    image: isDay ? IMG.clearDay : IMG.clearNight,
  };
};


export default function Home() {
  const [city, setCity] = useState("");
  const [query, setQuery] = useState("");
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [mlData, setMlData] = useState<MLData | null>(null);
  const [mlLoading, setMlLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searchTimeout, setSearchTimeout] = useState<any>(null);
  const [userProfile, setUserProfile] = useState('general');
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [forecastDays, setForecastDays] = useState<ForecastDay[]>([]);
  const [bestWindow, setBestWindow] = useState<BestWindow | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [themePref, setThemePref] = useState<'auto' | 'light' | 'dark'>('auto');

  useFocusEffect(
    React.useCallback(() => {
      loadUserProfile();
    }, [])
  );

  // Refresh the persistent AQI notification whenever the app comes back to
  // foreground. This keeps the system-tray AQI value reasonably current
  // without needing background fetch.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refreshRealtimeIfEnabled();
      }
    });
    return () => sub.remove();
  }, []);

  // Re-assert the daily 7 AM schedule on mount in case the OS dropped it
  // (preference is stored in AsyncStorage and read inside reconcileSchedules).
  useEffect(() => {
    reconcileSchedules();
  }, []);

  const loadUserProfile = async () => {
    const saved = await AsyncStorage.getItem('user_health_profile');
    if (saved) setUserProfile(saved);
    const t = await AsyncStorage.getItem('user_theme');
    if (t === 'auto' || t === 'light' || t === 'dark') setThemePref(t);
  };

  const loadExtras = async (lat: number, lon: number) => {
    // Alerts + multi-day forecast in parallel, both with offline fallback
    const [aResult, fResult] = await Promise.all([
      cachedFetch<{ alerts: AlertItem[] }>(ENDPOINTS.ALERTS, { cacheKey: 'alerts' }),
      cachedFetch<{ daily: ForecastDay[]; best_outdoor_window: BestWindow | null }>(
        `${ENDPOINTS.FORECAST}?lat=${lat}&lon=${lon}&days=3`,
        { cacheKey: `forecast::${Math.round(lat * 100)}::${Math.round(lon * 100)}` },
      ),
    ]);
    if (aResult) setAlerts(aResult.data.alerts || []);
    if (fResult) {
      setForecastDays(fResult.data.daily || []);
      setBestWindow(fResult.data.best_outdoor_window || null);
    }
  };

  const getPersonalizedAdvice = () => {
    if (!weather) return null;
    const aqi = weather.aqi;
    if (aqi === null) return null;

    if (userProfile === 'sensitive') {
      if (aqi > 50) return {
        title: "Sensitive Group Alert",
        msg: "AQI is elevated. Respiratory risks detected. Stay indoors if possible.",
        color: "#F87171",
        icon: "cloud-sharp"
      };
    } else if (userProfile === 'athlete') {
      if (aqi > 100) return {
        title: "Training Warning",
        msg: "Poor air quality for intense exercise. Move your workout indoors.",
        color: "#60A5FA",
        icon: "fitness"
      };
    } else if (userProfile === 'children') {
      if (aqi > 80) return {
        title: "Protection Alert",
        msg: "Unsafe for children/elderly to spend long periods outdoors today.",
        color: "#FACC15",
        icon: "shield-half"
      };
    } else {
      if (aqi > 150) return {
        title: "Health Advisory",
        msg: "Pollution levels are high. Avoid prolonged outdoor exertion.",
        color: "#4ADE80",
        icon: "alert-circle"
      };
    }
    return null;
  };

  const healthAdvice = getPersonalizedAdvice();

  const handleInputChange = (text: string) => {
    setQuery(text);
    if (text.trim().length > 2) {
      if (searchTimeout) clearTimeout(searchTimeout);
      const timeout = setTimeout(async () => {
        try {
          const res = await fetch(`${GEOCODING_URL}?name=${encodeURIComponent(text.trim())}&count=20`);
          const data = await res.json();
          if (data.results) {
            const indianCities = data.results.filter((item: any) =>
              item.country === "India" ||
              item.country_code === "IN" ||
              item.country_code === "in"
            );
            setSuggestions(indianCities.slice(0, 5));
            setShowSuggestions(indianCities.length > 0);
          } else {
            setSuggestions([]);
            setShowSuggestions(false);
          }
        } catch (e) {
          console.log("Autocomplete error", e);
        }
      }, 300);
      setSearchTimeout(timeout);
    } else {
      setSuggestions([]);
      setShowSuggestions(false);
    }
  };

  const handleSuggestionSelect = (suggestion: any) => {
    setQuery("");
    setShowSuggestions(false);
    Keyboard.dismiss();
    // Pass the geocoded name through so we don't reverse-geocode and end up
    // with a hyper-local neighbourhood name (e.g. "Sampangirama Nagar"
    // instead of "Bengaluru" for the city centre).
    fetchWeatherByCoords(suggestion.latitude, suggestion.longitude, suggestion.name);
  };


  // Fetch weather using coordinates
  const fetchWeatherByCoords = async (latitude: number, longitude: number, nameOverride?: string) => {
    try {
      setLoading(true);
      setError(null);
      setCoords({ lat: latitude, lon: longitude });

      // City name: prefer the caller-supplied name (from geocoded search), so we
      // don't reverse-geocode and over-specify (e.g. "Sampangirama Nagar" for
      // central Bengaluru). Only fall back to reverse geocoding when called
      // without a name (GPS-detected location).
      let cityName: string;
      if (nameOverride) {
        cityName = nameOverride;
      } else {
        const reverseGeoUrl = `${REVERSE_GEOCODING_URL}?lat=${latitude}&lon=${longitude}&format=json&zoom=14`;
        const reverseGeoRes = await fetch(reverseGeoUrl, {
          headers: { "User-Agent": "WeatherApp/1.0" },
        });
        const reverseGeoData = await reverseGeoRes.json();
        const address = reverseGeoData.address || {};
        // City-first preference: prefer the broader place name. Falls back to
        // smaller-grain entries only when nothing larger is available
        // (genuine villages / hamlets without a parent town).
        cityName = address.city ||
          address.town ||
          address.municipality ||
          address.county ||
          address.village ||
          address.suburb ||
          address.neighbourhood ||
          address.hamlet ||
          address.state_district ||
          address.state ||
          "Your Location";
      }

      // Persist the resolved location for the notification helper, then refresh
      // the realtime notification (no-op if the user hasn't enabled it).
      saveLastLocation({ lat: latitude, lon: longitude, name: cityName })
        .then(() => refreshRealtimeIfEnabled());

      // Get weather data using coordinates
      const weatherUrl = `${WEATHER_URL}?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m,surface_pressure,wind_speed_10m,weather_code,is_day,apparent_temperature,visibility&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min,weather_code,uv_index_max&hourly=temperature_2m,weather_code,is_day&timezone=auto&forecast_hours=24`;
      const weatherRes = await fetch(weatherUrl);
      const weatherData = await weatherRes.json();

      if (!weatherData.current) {
        throw new Error("Weather data not available");
      }

      // Fetch air quality data
      let aqi = null, pm25 = null, pm10 = null, co = null, no2 = null, so2 = null;
      let hourlyAqi: HourlyAqi[] = [];
      try {
        const aqiUrl = `${AIR_QUALITY_URL}?latitude=${latitude}&longitude=${longitude}&current=european_aqi,pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide&hourly=pm2_5,european_aqi&timezone=auto&forecast_hours=24`;
        const aqiRes = await fetch(aqiUrl);
        const aqiData = await aqiRes.json();
        if (aqiData.current) {
          aqi = aqiData.current.european_aqi;
          pm25 = aqiData.current.pm2_5;
          pm10 = aqiData.current.pm10;
          co = aqiData.current.carbon_monoxide;
          no2 = aqiData.current.nitrogen_dioxide;
          so2 = aqiData.current.sulphur_dioxide;
        }
        if (aqiData.hourly && aqiData.hourly.time) {
           for (let i = 0; i < Math.min(24, aqiData.hourly.time.length); i++) {
             hourlyAqi.push({
               time: aqiData.hourly.time[i],
               aqi: aqiData.hourly.european_aqi[i],
               pm25: aqiData.hourly.pm2_5[i],
             });
           }
        }
      } catch (e) {
        console.log("Air quality data not available");
      }

      // Process hourly forecast
      const hourlyForecast: HourlyForecast[] = [];
      if (weatherData.hourly) {
        const times = weatherData.hourly.time || [];
        const temps = weatherData.hourly.temperature_2m || [];
        const codes = weatherData.hourly.weather_code || [];
        const isDayArr = weatherData.hourly.is_day || [];

        for (let i = 0; i < Math.min(24, times.length); i++) {
          hourlyForecast.push({
            time: times[i],
            temp: temps[i],
            weatherCode: codes[i],
            isDay: isDayArr[i] === 1,
          });
        }
      }

      // Process daily forecast
      const dailyForecast: DailyForecast[] = [];
      if (weatherData.daily) {
        const times = weatherData.daily.time || [];
        const maxTemps = weatherData.daily.temperature_2m_max || [];
        const minTemps = weatherData.daily.temperature_2m_min || [];
        const codes = weatherData.daily.weather_code || [];

        for (let i = 0; i < Math.min(7, times.length); i++) {
          dailyForecast.push({
            date: times[i],
            maxTemp: maxTemps[i],
            minTemp: minTemps[i],
            weatherCode: codes[i],
          });
        }
      }

      // Get local time at the location
      const localTime = new Date().toLocaleString("en-US", {
        timeZone: weatherData.timezone,
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });

      const localDate = new Date().toLocaleString("en-US", {
        timeZone: weatherData.timezone,
        weekday: "long",
        month: "long",
        day: "numeric",
      });

      setWeather({
        name: cityName,
        temp: weatherData.current.temperature_2m,
        feelsLike: weatherData.current.apparent_temperature || weatherData.current.temperature_2m,
        humidity: weatherData.current.relative_humidity_2m,
        visibility: (weatherData.current.visibility || 10000) / 1000,
        uvIndex: weatherData.daily?.uv_index_max?.[0] || 0,
        pressure: Math.round(weatherData.current.surface_pressure),
        windSpeed: weatherData.current.wind_speed_10m,
        weatherCode: weatherData.current.weather_code,
        timezone: weatherData.timezone,
        isDay: weatherData.current.is_day === 1,
        localTime: `${localDate} • ${localTime}`,
        sunrise: weatherData.daily?.sunrise?.[0]?.split("T")[1] || "06:00",
        sunset: weatherData.daily?.sunset?.[0]?.split("T")[1] || "18:00",
        aqi,
        pm25,
        pm10,
        co,
        no2,
        so2,
        hourlyForecast,
        dailyForecast,
        hourlyAqi,
      });
      setCity(cityName);
      setQuery(cityName);

      // Try to fetch ML data + CPCB AQI
      try {
        setMlLoading(true);
        const mlRes = await fetch(`${ENDPOINTS.PREDICT}?city=${cityName}&lat=${latitude}&lon=${longitude}`);
        if (mlRes.ok) {
          const mlResult = await mlRes.json();
          setMlData(mlResult);
          if (mlResult?.cpcb?.cpcb_aqi != null) {
            setWeather(prev => prev ? { ...prev, aqi: mlResult.cpcb.cpcb_aqi } : prev);
            maybeFireSevereAlert(
              mlResult.cpcb.cpcb_aqi,
              { lat: latitude, lon: longitude, name: cityName },
              mlResult.cpcb.category,
              mlResult.cpcb.dominant_pollutant,
            );
            pushWidgetSnapshot({
              city: cityName,
              temp: weatherData?.current?.temperature_2m ?? null,
              condition: getWeatherInfo(weatherData?.current?.weather_code ?? 0, isDay).description,
              aqi: mlResult.cpcb.cpcb_aqi,
              category: mlResult.cpcb.category,
              color: mlResult.cpcb.color,
            });
          }
        } else {
          setMlData(null);
        }
      } catch (e) {
        setMlData(null);
      } finally {
        setMlLoading(false);
      }
      loadExtras(latitude, longitude);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  // Fetch weather using city name (with fallback search using Nominatim for small places)
  const fetchWeather = async (cityName: string) => {
    try {
      setLoading(true);
      setError(null);

      // Step 1: Try Open-Meteo geocoding first
      const geoUrl = `${GEOCODING_URL}?name=${encodeURIComponent(cityName)}&count=5`;
      const geoRes = await fetch(geoUrl);
      const geoData = await geoRes.json();

      let latitude: number;
      let longitude: number;
      let name: string;

      if (geoData.results && geoData.results.length > 0) {
        // Found in Open-Meteo
        ({ latitude, longitude, name } = geoData.results[0]);
      } else {
        // Fallback: Use Nominatim for smaller places (villages, hamlets)
        const nominatimUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(cityName)}&format=json&limit=1`;
        const nominatimRes = await fetch(nominatimUrl, {
          headers: { "User-Agent": "WeatherApp/1.0" },
        });
        const nominatimData = await nominatimRes.json();

        if (!nominatimData || nominatimData.length === 0) {
          throw new Error("Location not found. Try adding district or state (e.g., 'Kurichy, Kottayam')");
        }

        latitude = parseFloat(nominatimData[0].lat);
        longitude = parseFloat(nominatimData[0].lon);
        name = nominatimData[0].display_name.split(",")[0];
      }

      setCoords({ lat: latitude, lon: longitude });
      saveLastLocation({ lat: latitude, lon: longitude, name }).then(() => refreshRealtimeIfEnabled());

      // Step 2: Get weather data using coordinates
      const weatherUrl = `${WEATHER_URL}?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m,surface_pressure,wind_speed_10m,weather_code,is_day,apparent_temperature,visibility&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min,weather_code,uv_index_max&hourly=temperature_2m,weather_code,is_day&timezone=auto&forecast_hours=24`;
      const weatherRes = await fetch(weatherUrl);
      const weatherData = await weatherRes.json();

      if (!weatherData.current) {
        throw new Error("Weather data not available");
      }

      // Fetch air quality data
      let aqi = null, pm25 = null, pm10 = null, co = null, no2 = null, so2 = null;
      let hourlyAqi: HourlyAqi[] = [];
      try {
        const aqiUrl = `${AIR_QUALITY_URL}?latitude=${latitude}&longitude=${longitude}&current=european_aqi,pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide&hourly=pm2_5,european_aqi&timezone=auto&forecast_hours=24`;
        const aqiRes = await fetch(aqiUrl);
        const aqiData = await aqiRes.json();
        if (aqiData.current) {
          aqi = aqiData.current.european_aqi;
          pm25 = aqiData.current.pm2_5;
          pm10 = aqiData.current.pm10;
          co = aqiData.current.carbon_monoxide;
          no2 = aqiData.current.nitrogen_dioxide;
          so2 = aqiData.current.sulphur_dioxide;
        }
        if (aqiData.hourly && aqiData.hourly.time) {
           for (let i = 0; i < Math.min(24, aqiData.hourly.time.length); i++) {
             hourlyAqi.push({
               time: aqiData.hourly.time[i],
               aqi: aqiData.hourly.european_aqi[i],
               pm25: aqiData.hourly.pm2_5[i],
             });
           }
        }
      } catch (e) {
        console.log("Air quality data not available");
      }

      // Process hourly forecast
      const hourlyForecast: HourlyForecast[] = [];
      if (weatherData.hourly) {
        const times = weatherData.hourly.time || [];
        const temps = weatherData.hourly.temperature_2m || [];
        const codes = weatherData.hourly.weather_code || [];
        const isDayArr = weatherData.hourly.is_day || [];

        for (let i = 0; i < Math.min(24, times.length); i++) {
          hourlyForecast.push({
            time: times[i],
            temp: temps[i],
            weatherCode: codes[i],
            isDay: isDayArr[i] === 1,
          });
        }
      }

      // Process daily forecast
      const dailyForecast: DailyForecast[] = [];
      if (weatherData.daily) {
        const times = weatherData.daily.time || [];
        const maxTemps = weatherData.daily.temperature_2m_max || [];
        const minTemps = weatherData.daily.temperature_2m_min || [];
        const codes = weatherData.daily.weather_code || [];

        for (let i = 0; i < Math.min(7, times.length); i++) {
          dailyForecast.push({
            date: times[i],
            maxTemp: maxTemps[i],
            minTemp: minTemps[i],
            weatherCode: codes[i],
          });
        }
      }

      // Get local time at the location
      const localTime = new Date().toLocaleString("en-US", {
        timeZone: weatherData.timezone,
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });

      const localDate = new Date().toLocaleString("en-US", {
        timeZone: weatherData.timezone,
        weekday: "long",
        month: "long",
        day: "numeric",
      });

      setWeather({
        name,
        temp: weatherData.current.temperature_2m,
        feelsLike: weatherData.current.apparent_temperature || weatherData.current.temperature_2m,
        humidity: weatherData.current.relative_humidity_2m,
        visibility: (weatherData.current.visibility || 10000) / 1000,
        uvIndex: weatherData.daily?.uv_index_max?.[0] || 0,
        pressure: Math.round(weatherData.current.surface_pressure),
        windSpeed: weatherData.current.wind_speed_10m,
        weatherCode: weatherData.current.weather_code,
        timezone: weatherData.timezone,
        isDay: weatherData.current.is_day === 1,
        localTime: `${localDate} • ${localTime}`,
        sunrise: weatherData.daily?.sunrise?.[0]?.split("T")[1] || "06:00",
        sunset: weatherData.daily?.sunset?.[0]?.split("T")[1] || "18:00",
        aqi,
        pm25,
        pm10,
        co,
        no2,
        so2,
        hourlyForecast,
        dailyForecast,
        hourlyAqi,
      });
      setCity(name);

      // Try to fetch ML data + CPCB AQI
      try {
        setMlLoading(true);
        const mlRes = await fetch(`${ENDPOINTS.PREDICT}?city=${name}&lat=${latitude}&lon=${longitude}`);
        if (mlRes.ok) {
          const mlResult = await mlRes.json();
          setMlData(mlResult);
          if (mlResult?.cpcb?.cpcb_aqi != null) {
            setWeather(prev => prev ? { ...prev, aqi: mlResult.cpcb.cpcb_aqi } : prev);
            maybeFireSevereAlert(
              mlResult.cpcb.cpcb_aqi,
              { lat: latitude, lon: longitude, name },
              mlResult.cpcb.category,
              mlResult.cpcb.dominant_pollutant,
            );
            pushWidgetSnapshot({
              city: name,
              temp: weatherData?.current?.temperature_2m ?? null,
              condition: getWeatherInfo(weatherData?.current?.weather_code ?? 0, isDay).description,
              aqi: mlResult.cpcb.cpcb_aqi,
              category: mlResult.cpcb.category,
              color: mlResult.cpcb.color,
            });
          }
        } else {
          setMlData(null);
        }
      } catch (e) {
        setMlData(null);
      } finally {
        setMlLoading(false);
      }
      loadExtras(latitude, longitude);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  // Request location permission and get current location
  const requestLocationPermission = async () => {
    try {
      setLoading(true);
      setLocationStatus("Requesting location permission...");

      const { status } = await Location.requestForegroundPermissionsAsync();

      if (status !== "granted") {
        setLocationStatus(null);
        setError("Location permission denied. Search for a city manually.");
        setLoading(false);
        return;
      }

      setLocationStatus("Getting your location...");

      // Try to get last known location first (faster)
      let location = await Location.getLastKnownPositionAsync();

      // If no last known location, get current position with timeout
      if (!location) {
        location = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Low,
          timeInterval: 10000,
        });
      }

      if (!location) {
        throw new Error("Could not determine location");
      }

      setLocationStatus(null);
      await fetchWeatherByCoords(location.coords.latitude, location.coords.longitude);
    } catch (e) {
      setLocationStatus(null);
      console.log("Location error:", e);
      setError("Could not get location. Search for a city manually.");
      setLoading(false);
    }
  };

  useEffect(() => {
    requestLocationPermission();
  }, []);

  const handleSubmit = () => {
    if (!query.trim()) return;
    fetchWeather(query.trim());
    Keyboard.dismiss(); // hide keyboard on submit
  };

  const temp = weather?.temp ?? 0;
  // Theme preference overrides the auto day/night detection.
  // - 'auto'  → use weather.isDay (the existing sunrise/sunset behaviour)
  // - 'light' → force day theme (sunny background, light gradient)
  // - 'dark'  → force night theme (starry background, dark gradient)
  const isDay = themePref === 'light' ? true
              : themePref === 'dark'  ? false
              : (weather?.isDay ?? true);
  const weatherInfo = getWeatherInfo(weather?.weatherCode ?? 0, isDay);
  const description = weatherInfo.description;
  const icon = weatherInfo.icon;
  const bgColors = weatherInfo.bg;
  const bgImage = weatherInfo.image;
  const humidity = weather?.humidity ?? 0;
  const pressure = weather?.pressure ?? 0;
  const windSpeed = weather?.windSpeed ?? 0;
  const sunrise = weather?.sunrise ?? "06:00";
  const sunset = weather?.sunset ?? "18:00";
  const locationTime = weather?.localTime ?? "";
  const aqi = weather?.aqi ?? null;
  const pm25 = weather?.pm25 ?? null;
  const pm10 = weather?.pm10 ?? null;
  const aqiInfo = getAqiInfo(aqi);
  const hourlyForecast = weather?.hourlyForecast ?? [];
  const feelsLike = weather?.feelsLike ?? temp;
  const visibility = weather?.visibility ?? 0;
  const uvIndex = weather?.uvIndex ?? 0;
  const co = weather?.co ?? null;
  const no2 = weather?.no2 ?? null;
  const so2 = weather?.so2 ?? null;
  const dailyForecast = weather?.dailyForecast ?? [];
  const hourlyAqi = weather?.hourlyAqi ?? [];

  // Plain-English summaries that drive the two trend cards on the home screen.
  // Computed once per render so the JSX stays declarative.
  const tempSummary = (() => {
    if (!hourlyForecast.length) return { min: 0, max: 0, now: 0, trendText: '' };
    const temps = hourlyForecast.map(h => h.temp);
    const min = Math.round(Math.min(...temps));
    const max = Math.round(Math.max(...temps));
    const now = Math.round(temps[0]);
    const end = Math.round(temps[temps.length - 1]);
    const delta = end - now;
    let trendText = `Temperature stays steady around ${now}° all day`;
    if (delta >= 3) trendText = `Warming up about ${delta}° over the next day`;
    else if (delta <= -3) trendText = `Cooling down about ${Math.abs(delta)}° over the next day`;
    return { min, max, now, trendText };
  })();

  const pmSummary = (() => {
    if (!hourlyAqi.length) return { min: 0, max: 0, avg: 0, band: { color: '#22c55e', label: 'Clean air', advice: '' } };
    const pms = hourlyAqi.map(h => Math.round(h.pm25));
    const min = Math.min(...pms);
    const max = Math.max(...pms);
    const avg = Math.round(pms.reduce((a, b) => a + b, 0) / pms.length);
    // CPCB 24h PM2.5 thresholds (µg/m³): 30 / 60 / 90 / 120 / 250
    let band = { color: '#22c55e', label: 'Clean air', advice: 'Safe to breathe — no precautions needed.' };
    if (avg > 250)      band = { color: '#7f1d1d', label: 'Severe',       advice: 'Stay indoors. Use a mask if you must go out.' };
    else if (avg > 120) band = { color: '#a855f7', label: 'Very poor',    advice: 'Avoid outdoor exercise. N95 mask recommended.' };
    else if (avg > 90)  band = { color: '#ef4444', label: 'Poor',         advice: 'Reduce time outdoors, especially for kids and elderly.' };
    else if (avg > 60)  band = { color: '#f59e0b', label: 'Moderate',     advice: 'Sensitive groups should limit outdoor exertion.' };
    else if (avg > 30)  band = { color: '#84cc16', label: 'Satisfactory', advice: 'Generally fine for most people.' };
    return { min, max, avg, band };
  })();

  // Format hour for display
  const formatHour = (timeString: string) => {
    const date = new Date(timeString);
    return date.toLocaleTimeString("en-US", { hour: "numeric", hour12: true });
  };

  return (
    <View className="flex-1">
      <ImageBackground
        source={{ uri: bgImage }}
        className="flex-1"
        resizeMode="cover"
      >
        <LinearGradient
          colors={["rgba(0,0,0,0.3)", "rgba(0,0,0,0.7)"]}
          className="flex-1"
        >
          {/* Animated weather overlay (sun/moon/rain/fog/snow/clouds/thunder) */}
          <WeatherAnimation code={weather?.weatherCode ?? 0} isDay={isDay} />

          <ScrollView
            className="flex-1"
            contentContainerStyle={{ paddingBottom: 100 }}
            showsVerticalScrollIndicator={false}
          >
            {/* Header */}
            <View className="px-6 pt-14" style={{ zIndex: 50, elevation: 50 }}>
              {/* Search Bar */}
              <View className="z-50 relative" style={{ zIndex: 50, elevation: 50 }}>
                <View className="flex-row items-center bg-white/20 backdrop-blur-lg px-4 py-3 rounded-2xl border border-white/30">
                  <Ionicons name="search" size={20} color="white" />
                  <TextInput
                    placeholder="Search city..."
                    placeholderTextColor="rgba(255,255,255,0.6)"
                    className="text-white flex-1 ml-3 text-base"
                    value={query}
                    onChangeText={handleInputChange}
                    onSubmitEditing={handleSubmit}
                    returnKeyType="search"
                  />
                  {query.length > 0 && (
                    <Pressable onPress={() => { setQuery(""); setShowSuggestions(false); }} className="mr-3">
                      <Ionicons name="close-circle" size={20} color="rgba(255,255,255,0.6)" />
                    </Pressable>
                  )}
                  <Pressable onPress={requestLocationPermission} className="ml-2 border-l border-white/20 pl-3">
                    <Ionicons name="location" size={22} color="white" />
                  </Pressable>
                </View>

                {/* Autocomplete Dropdown */}
                {showSuggestions && suggestions.length > 0 && (
                  <View
                    className="absolute top-[100%] left-0 right-0 mt-2 bg-white/95 backdrop-blur-xl rounded-2xl overflow-hidden border border-slate-200 shadow-xl"
                    style={{ zIndex: 1000, elevation: 1000 }}
                  >
                    {suggestions.map((item, index) => (
                      <Pressable
                        key={index}
                        className={`px-4 py-3 border-slate-100 ${index !== suggestions.length - 1 ? 'border-b' : ''}`}
                        onPress={() => handleSuggestionSelect(item)}
                      >
                        <Text className="text-slate-800 font-semibold">{item.name}</Text>
                        <Text className="text-slate-500 text-xs mt-0.5">
                          {[item.admin1, item.country].filter(Boolean).join(", ")}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>

              {/* Error message */}
              {error && (
                <View className="bg-red-500/30 backdrop-blur-lg mt-4 p-3 rounded-xl border border-red-400/50">
                  <Text className="text-white text-center">{error}</Text>
                </View>
              )}
            </View>

            {/* Loading indicator */}
            {loading && (
              <View className="items-center justify-center mt-40">
                <View className="bg-white/20 backdrop-blur-lg p-8 rounded-3xl">
                  <ActivityIndicator size="large" color="#fff" />
                  <Text className="text-white mt-4 text-center font-medium">
                    {locationStatus || "Loading weather..."}
                  </Text>
                </View>
              </View>
            )}

            {/* Weather content */}
            {!loading && weather && (
              <>
                {/* Main Weather Display */}
                <View className="items-center mt-8 px-6">
                  {/* City Name Header */}
                  <View className="flex-row items-center justify-center w-full mb-6">
                    <View className="items-center">
                      <Text className="text-white text-xl font-bold">{city}</Text>
                      <Text className="text-white/70 text-sm">Current Weather</Text>
                    </View>
                  </View>

                  {/* Animated notification banner — pulsing dot, slide-in entrance, staggered city pills */}
                  <NotificationBanner alerts={alerts} />

                  {/* Dev API-host indicator — only visible in dev builds */}
                  {__DEV__ && (
                    <View style={{
                      alignSelf: 'center',
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 8,
                      backgroundColor: 'rgba(255,255,255,0.08)',
                      borderWidth: 1,
                      borderColor: 'rgba(255,255,255,0.12)',
                      marginBottom: 6,
                    }}>
                      <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 9 }}>
                        API: {API_HOST_INFO.host}{API_HOST_INFO.fallbackUsed ? ' (fallback)' : ''}
                      </Text>
                    </View>
                  )}

                  {/* Live AQI Section */}
                  <View className="w-full bg-white/10 backdrop-blur-xl rounded-[32px] p-8 border border-white/20 shadow-lg">
                    <View className="flex-row justify-between items-start">
                      <View>
                        <View className="flex-row items-center mb-2">
                          <View className="w-2 h-2 rounded-full bg-white/70 mr-2" />
                          <Text className="text-white/60 text-xs uppercase tracking-widest font-semibold">Live AQI</Text>
                        </View>
                        <Text className="text-white text-8xl font-black tracking-tighter" style={{ color: aqiInfo.color }}>
                          {aqi !== null ? aqi : '--'}
                        </Text>
                      </View>

                      <View className="items-end pt-2">
                        <View
                          className="px-4 py-2 rounded-2xl border"
                          style={{
                            backgroundColor: aqiInfo.color + '20',
                            borderColor: aqiInfo.color + '40'
                          }}
                        >
                          <Text
                            className="font-bold text-sm tracking-wide"
                            style={{ color: aqiInfo.color }}
                          >
                            {aqiInfo.label}
                          </Text>
                        </View>
                      </View>
                    </View>

                    <View className="h-px w-full bg-white/10 my-6" />

                    {/* PM2.5 / PM10 / Additional Pollutants Values */}
                    <View className="w-full flex-row justify-between px-1 mb-4">
                      <View>
                        <Text className="text-white/50 text-xs uppercase tracking-wider mb-1">PM2.5</Text>
                        <Text className="text-white/90 font-semibold text-base">{pm25 !== null ? pm25.toFixed(1) : '--'} <Text className="text-white/50 text-xs font-normal">µg/m³</Text></Text>
                      </View>
                      <View className="items-end">
                        <Text className="text-white/50 text-xs uppercase tracking-wider mb-1">PM10</Text>
                        <Text className="text-white/90 font-semibold text-base">{pm10 !== null ? pm10.toFixed(1) : '--'} <Text className="text-white/50 text-xs font-normal">µg/m³</Text></Text>
                      </View>
                    </View>

                    <View className="w-full flex-row justify-between px-1 mb-6">
                      <View>
                        <Text className="text-white/50 text-[10px] uppercase tracking-wider mb-1">CO</Text>
                        <Text className="text-white/90 font-medium text-sm">{co !== null ? co.toFixed(1) : '--'} <Text className="text-white/50 text-[10px] font-normal">µg/m³</Text></Text>
                      </View>
                      <View className="items-center">
                        <Text className="text-white/50 text-[10px] uppercase tracking-wider mb-1">NO2</Text>
                        <Text className="text-white/90 font-medium text-sm">{no2 !== null ? no2.toFixed(1) : '--'} <Text className="text-white/50 text-[10px] font-normal">µg/m³</Text></Text>
                      </View>
                      <View className="items-end">
                        <Text className="text-white/50 text-[10px] uppercase tracking-wider mb-1">SO2</Text>
                        <Text className="text-white/90 font-medium text-sm">{so2 !== null ? so2.toFixed(1) : '--'} <Text className="text-white/50 text-[10px] font-normal">µg/m³</Text></Text>
                      </View>
                    </View>

                    {/* AQI Scale Bar Component */}
                    <View className="w-full">
                      <View className="flex-row justify-between mb-2 px-1">
                        <Text style={styles.scaleText}>Good</Text>
                        <Text style={styles.scaleText}>Mod.</Text>
                        <Text style={styles.scaleText}>UnH.</Text>
                        <Text style={styles.scaleText}>Haz.</Text>
                      </View>
                      <View style={styles.scaleBarContainer}>
                        <LinearGradient
                          start={{ x: 0, y: 0 }}
                          end={{ x: 1, y: 0 }}
                          colors={['#4ADE80', '#FACC15', '#FB923C', '#F87171', '#C084FC', '#9F1239']}
                          style={styles.scaleBar}
                        />
                        {/* Pointer calculation based roughly on 0-500 scale */}
                        {aqi !== null && (
                          <View
                            style={[
                              styles.scalePointer,
                              { left: `${Math.min(Math.max((aqi / 500) * 100, 0), 100)}%` }
                            ]}
                          >
                            <View className="w-4 h-4 rounded-full bg-white shadow-md border-2 border-slate-800" />
                          </View>
                        )}
                      </View>
                    </View>
                  </View>

                  {/* Personalized Health Advice Card */}
                  {healthAdvice && (
                    <View
                      className="w-full mt-6 rounded-[32px] p-5 border shadow-lg overflow-hidden"
                      style={{ backgroundColor: `${healthAdvice.color}15`, borderColor: `${healthAdvice.color}30` }}
                    >
                      <View className="flex-row items-center border-b pb-3 mb-3" style={{ borderBottomColor: `${healthAdvice.color}20` }}>
                        <Ionicons name={healthAdvice.icon as any} size={22} color={healthAdvice.color} />
                        <Text className="font-black ml-2 uppercase tracking-widest text-[11px]" style={{ color: healthAdvice.color }}>
                          {healthAdvice.title}
                        </Text>
                      </View>
                      <Text className="text-white font-medium text-sm leading-5">
                        {healthAdvice.msg}
                      </Text>
                    </View>
                  )}

                  {/* The scale bar was moved inside the main card above */}

                  {/* Weather Details Card */}
                  <View className="w-full mt-6 bg-white/10 backdrop-blur-xl rounded-[32px] p-6 border border-white/20 shadow-lg">
                    <View className="flex-row items-center justify-between px-2">
                      <View className="items-center flex-row">
                        <Ionicons name={icon as any} size={48} color="white" />
                        <Text className="text-white text-5xl font-light ml-4 tracking-tighter">
                          {Math.round(temp)}°
                        </Text>
                      </View>
                      <View className="flex-1 items-end">
                        <Text className="text-white text-lg font-medium capitalize tracking-wide">{description}</Text>
                        <Text className="text-white/60 text-xs mt-1">Local Time</Text>
                      </View>
                    </View>

                    <View className="h-px w-full bg-white/10 my-5" />

                    <View className="flex-row justify-between px-4 mb-5">
                      <View className="items-center">
                        <Ionicons name="water-outline" size={20} color="rgba(255,255,255,0.7)" />
                        <Text className="text-white font-medium mt-2">{humidity}%</Text>
                        <Text className="text-white/50 text-[10px] uppercase font-bold mt-1">Humidity</Text>
                      </View>
                      <View className="items-center">
                        <Ionicons name="navigate-outline" size={20} color="rgba(255,255,255,0.7)" />
                        <Text className="text-white font-medium mt-2">{Math.round(windSpeed)} km/h</Text>
                        <Text className="text-white/50 text-[10px] uppercase font-bold mt-1">Wind</Text>
                      </View>
                      <View className="items-center">
                        <Ionicons name="speedometer-outline" size={20} color="rgba(255,255,255,0.7)" />
                        <Text className="text-white font-medium mt-2">{pressure} hPa</Text>
                        <Text className="text-white/50 text-[10px] uppercase font-bold mt-1">Pressure</Text>
                      </View>
                    </View>

                    <View className="flex-row justify-between px-4">
                      <View className="items-center">
                        <Ionicons name="thermometer-outline" size={20} color="rgba(255,255,255,0.7)" />
                        <Text className="text-white font-medium mt-2">{Math.round(feelsLike)}°</Text>
                        <Text className="text-white/50 text-[10px] uppercase font-bold mt-1">Feels Like</Text>
                      </View>
                      <View className="items-center">
                        <Ionicons name="eye-outline" size={20} color="rgba(255,255,255,0.7)" />
                        <Text className="text-white font-medium mt-2">{visibility.toFixed(1)} km</Text>
                        <Text className="text-white/50 text-[10px] uppercase font-bold mt-1">Visibility</Text>
                      </View>
                      <View className="items-center">
                        <Ionicons name="sunny-outline" size={20} color="rgba(255,255,255,0.7)" />
                        <Text className="text-white font-medium mt-2">{uvIndex}</Text>
                        <Text className="text-white/50 text-[10px] uppercase font-bold mt-1">UV Index</Text>
                      </View>
                    </View>
                  </View>

                  <View className="mt-4">
                    <Text className="text-white/60 text-xs">Last Update: {locationTime}</Text>
                  </View>

                </View>

                {/* 24-Hour Forecast Graph */}
                {hourlyForecast.length > 0 && (
                  <View className="mt-6 mx-6 bg-white/10 backdrop-blur-xl rounded-3xl p-4 border border-white/20">
                    <View className="flex-row justify-between items-center mb-2 px-2">
                      <Text className="text-white font-bold text-lg">Temperature next 24 hours</Text>
                      <View className="flex-row items-center bg-orange-500/15 px-2 py-1 rounded-full">
                        <Ionicons name="thermometer-outline" size={11} color="#FB923C" />
                        <Text className="text-orange-300 text-[10px] font-bold ml-1">°C</Text>
                      </View>
                    </View>
                    <Text className="text-white/60 text-xs mb-3 px-2">{tempSummary.trendText}</Text>

                    {/* Min / Now / Max chips */}
                    <View className="flex-row justify-between px-2 mb-2">
                      <View className="items-center flex-1">
                        <Text className="text-white/50 text-[10px] uppercase tracking-wider">Coolest</Text>
                        <Text className="text-blue-300 text-base font-bold mt-0.5">{tempSummary.min}°</Text>
                      </View>
                      <View className="items-center flex-1 border-x border-white/10">
                        <Text className="text-white/50 text-[10px] uppercase tracking-wider">Now</Text>
                        <Text className="text-white text-base font-bold mt-0.5">{tempSummary.now}°</Text>
                      </View>
                      <View className="items-center flex-1">
                        <Text className="text-white/50 text-[10px] uppercase tracking-wider">Warmest</Text>
                        <Text className="text-orange-300 text-base font-bold mt-0.5">{tempSummary.max}°</Text>
                      </View>
                    </View>

                    <LineChart
                      data={{
                        labels: hourlyForecast.filter((_, i) => i % 4 === 0).map(h => formatHour(h.time).split(' ')[0]),
                        datasets: [
                          {
                            data: hourlyForecast.filter((_, i) => i % 4 === 0).map(h => h.temp)
                          }
                        ]
                      }}
                      width={Dimensions.get("window").width - 80}
                      height={180}
                      yAxisSuffix="°"
                      yAxisInterval={1}
                      chartConfig={{
                        backgroundColor: "transparent",
                        backgroundGradientFrom: "#ffffff",
                        backgroundGradientFromOpacity: 0,
                        backgroundGradientTo: "#ffffff",
                        backgroundGradientToOpacity: 0,
                        decimalPlaces: 0,
                        color: (opacity = 1) => `rgba(255, 255, 255, ${opacity})`,
                        labelColor: (opacity = 1) => `rgba(255, 255, 255, ${opacity * 0.7})`,
                        style: {
                          borderRadius: 16
                        },
                        propsForDots: {
                          r: "4",
                          strokeWidth: "2",
                          stroke: "#4facfe"
                        }
                      }}
                      bezier
                      style={{
                        marginVertical: 8,
                        borderRadius: 16
                      }}
                    />
                  </View>
                )}

                {/* Machine Learning Advanced Panel */}
                <View className="mt-6 mx-6 bg-white/10 backdrop-blur-xl rounded-3xl p-6 border border-white/20">
                  <View className="flex-row items-center justify-between mb-4">
                    <View className="flex-row items-center flex-1">
                      <Ionicons name="analytics" size={24} color="#C084FC" />
                      <Text className="text-white font-bold text-lg ml-2">ML Precision Forecast (24H)</Text>
                    </View>
                    {mlData?.forecast_24h?.active_label && (
                      <View className="bg-[#C084FC]/15 border border-[#C084FC]/40 px-2.5 py-1 rounded-full">
                        <Text className="text-[#C084FC] text-[10px] font-bold uppercase tracking-wider">
                          {mlData.forecast_24h.active_label}
                        </Text>
                      </View>
                    )}
                  </View>

                    {mlLoading ? (
                      <View className="items-center justify-center p-4">
                        <ActivityIndicator color="#C084FC" />
                      </View>
                    ) : mlData ? (
                      <View>
                        {(() => {
                          const fc = mlData.forecast_24h;
                          const activeId = fc.active_model || 'xgboost';
                          const activeLabel = (fc.active_label || activeId).replace(/_/g, ' ');
                          const activeFamily = fc.active_family;
                          const activeRmse = fc.active_rmse;
                          const activePred = fc.active_prediction ?? fc.xgboost;
                          const conf = mlData.confidence?.active
                            ?? mlData.confidence?.xgboost
                            ?? null;
                          return (
                            <View className="items-center px-2 py-4">
                              <Text className="text-white/60 text-xs font-bold uppercase tracking-wider mb-2">
                                {activeLabel}
                              </Text>
                              {activeFamily && (
                                <Text className="text-white/40 text-[10px] mb-3">{activeFamily}</Text>
                              )}
                              <Text className="text-[#C084FC] text-6xl font-black">{activePred}</Text>
                              <Text className="text-white/50 text-[11px] mt-1 mb-3">predicted AQI · 24h</Text>
                              {conf && (
                                <View className="items-center">
                                  <Text className="text-white/70 text-xs">
                                    ± {conf.uncertainty_pct}%  ·  range {conf.range_low}–{conf.range_high}
                                  </Text>
                                  <Text className="text-white/50 text-[11px] mt-1">
                                    confidence {Math.round(conf.score * 100)}%
                                    {activeRmse != null ? `  ·  RMSE ${activeRmse.toFixed(2)}` : ''}
                                  </Text>
                                </View>
                              )}
                            </View>
                          );
                        })()}
                        {mlData.confidence && (
                          <Text className="text-white/40 text-[10px] mt-3 text-center italic">
                            Forecast horizon: {mlData.confidence.horizon_hours}h. Uncertainty grows with horizon.
                          </Text>
                        )}

                        {/* Explainable AI Panel */}
                        {mlData.feature_impact && (
                          <View className="mt-8 border-t border-white/10 pt-6">
                            <View className="flex-row items-center mb-4">
                              <Ionicons name="bulb-outline" size={20} color="#FACC15" />
                              <Text className="text-white font-bold text-sm ml-2">Explainable AI: Impact Factors</Text>
                            </View>
                            {mlData.feature_impact.map((feature, idx) => (
                              <View key={idx} className="mb-3">
                                <View className="flex-row justify-between mb-1">
                                  <Text className="text-white/80 text-xs">{feature.name}</Text>
                                  <Text className="text-white text-xs font-bold">{feature.impact}%</Text>
                                </View>
                                <View className="w-full h-2 bg-white/10 rounded-full overflow-hidden">
                                  <View
                                    className="h-full rounded-full"
                                    style={{ width: `${Math.min(100, Math.max(0, feature.impact))}%`, backgroundColor: feature.color }}
                                  />
                                </View>
                              </View>
                            ))}
                          </View>
                        )}
                      </View>
                    ) : (
                      <View className="items-center justify-center p-4">
                        <Text className="text-white/60 text-center">ML model registry currently offline.</Text>
                        <Text className="text-white/40 text-[10px] text-center mt-1">Start the Python backend to view precision forecasts.</Text>
                      </View>
                    )}
                </View>

                {/* Best Outdoor Window — derived from next 12h forecast */}
                {bestWindow && (
                  <View className="mt-6 mx-6 rounded-3xl p-5 border"
                        style={{ backgroundColor: bestWindow.color + '15', borderColor: bestWindow.color + '40' }}>
                    <View className="flex-row items-center mb-2">
                      <Ionicons name="walk" size={20} color={bestWindow.color} />
                      <Text className="text-white font-bold text-sm ml-2 uppercase tracking-wider">Best time to step outside</Text>
                    </View>
                    <View className="flex-row items-center justify-between mt-2">
                      <View>
                        <Text className="text-white text-2xl font-black">
                          {bestWindow.start_label} – {bestWindow.end_label}
                        </Text>
                        <Text className="text-white/60 text-xs mt-1">
                          {bestWindow.duration_hours}h window · avg AQI {bestWindow.avg_aqi}
                        </Text>
                      </View>
                      <View className="px-3 py-1 rounded-full" style={{ backgroundColor: bestWindow.color + '30' }}>
                        <Text className="text-xs font-bold" style={{ color: bestWindow.color }}>
                          {bestWindow.category}
                        </Text>
                      </View>
                    </View>
                  </View>
                )}

                {/* 3-Day AQI Forecast (pollution version of weather forecast) */}
                {forecastDays.length > 0 && (
                  <View className="mt-6 mx-6 bg-white/10 backdrop-blur-xl rounded-3xl p-5 border border-white/20">
                    <View className="flex-row items-center mb-4">
                      <Ionicons name="calendar" size={20} color="#60A5FA" />
                      <Text className="text-white font-bold text-lg ml-2">3-Day AQI Forecast</Text>
                    </View>
                    <View className="flex-row" style={{ gap: 8 }}>
                      {forecastDays.slice(0, 3).map((day, idx) => {
                        const d = new Date(day.date);
                        const dayLabel = idx === 0
                          ? 'Today'
                          : d.toLocaleDateString(undefined, { weekday: 'short' });
                        return (
                          <View
                            key={day.date}
                            className="flex-1 rounded-2xl p-3 border"
                            style={{ backgroundColor: day.peak_color + '15', borderColor: day.peak_color + '40' }}
                          >
                            <Text className="text-white/70 text-[10px] uppercase tracking-wider font-bold">{dayLabel}</Text>
                            <Text className="text-white/50 text-[10px] mb-2">{d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</Text>
                            <Text className="text-3xl font-black" style={{ color: day.peak_color }}>{day.peak_aqi}</Text>
                            <Text className="text-white/50 text-[10px] mt-0.5">peak @ {day.peak_hour}</Text>
                            <View className="h-px bg-white/10 my-2" />
                            <Text className="text-white/60 text-[10px]">avg {day.avg_aqi}</Text>
                            <Text className="text-[10px] font-bold mt-1" style={{ color: day.peak_color }}>
                              {day.peak_category}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                    <Text className="text-white/40 text-[10px] mt-3 text-center italic">
                      Pollutant trajectory: Open-Meteo CAMS · Daily AQI graded per CPCB NAQI
                    </Text>
                  </View>
                )}

                {/* Pollutant Breakdown — all 7 CPCB pollutants vs limits */}
                {mlData?.cpcb?.sub_indices && (
                  <View className="mt-6 mx-6 bg-white/10 backdrop-blur-xl rounded-3xl p-5 border border-white/20">
                    <View className="flex-row items-center mb-4">
                      <Ionicons name="flask" size={20} color="#C084FC" />
                      <Text className="text-white font-bold text-lg ml-2">Pollutant Breakdown</Text>
                    </View>
                    <Text className="text-white/50 text-[11px] mb-3">
                      Sub-index per CPCB. Bars fill toward AQI 200 (Moderate threshold).
                    </Text>
                    {(() => {
                      const labels: Record<string, string> = {
                        pm25: 'PM2.5', pm10: 'PM10', no2: 'NO₂', so2: 'SO₂', co: 'CO', o3: 'O₃', nh3: 'NH₃',
                      };
                      const subs = mlData.cpcb!.sub_indices!;
                      const dom = mlData.cpcb!.dominant_pollutant;
                      const order = ['pm25', 'pm10', 'no2', 'so2', 'co', 'o3', 'nh3'];
                      return order.map(key => {
                        if (subs[key] === undefined) return null;
                        const sub = subs[key];
                        const ratio = Math.min((sub / 200) * 100, 100);
                        const isHigh = sub > 100;
                        const barColor = sub > 200 ? '#FF0000' : isHigh ? '#FF9933' : '#A3C853';
                        const isDominant = labels[key] === dom;
                        return (
                          <View key={key} className="mb-3">
                            <View className="flex-row justify-between mb-1">
                              <View className="flex-row items-center">
                                <Text className="text-white/90 text-xs font-bold">{labels[key]}</Text>
                                {isDominant && (
                                  <View className="ml-2 bg-red-500/20 border border-red-400/40 px-2 py-0.5 rounded-full">
                                    <Text className="text-red-300 text-[9px] font-bold uppercase">Dominant</Text>
                                  </View>
                                )}
                              </View>
                              <Text className="text-white text-xs font-bold">{sub}</Text>
                            </View>
                            <View className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                              <View
                                className="h-full rounded-full"
                                style={{ width: `${ratio}%`, backgroundColor: barColor }}
                              />
                            </View>
                          </View>
                        );
                      });
                    })()}
                  </View>
                )}

                {/* Hourly AQI Graph */}
                {hourlyAqi.length > 0 && (
                  <View className="mt-6 mx-6 bg-white/10 backdrop-blur-xl rounded-3xl p-4 border border-white/20">
                    <View className="flex-row justify-between items-center mb-2 px-2">
                      <Text className="text-white font-bold text-lg">Fine dust over the day</Text>
                      <View className="flex-row items-center px-2 py-1 rounded-full" style={{ backgroundColor: pmSummary.band.color + '22' }}>
                        <Ionicons name="ellipse" size={8} color={pmSummary.band.color} />
                        <Text className="text-[10px] font-bold ml-1.5" style={{ color: pmSummary.band.color }}>{pmSummary.band.label.toUpperCase()}</Text>
                      </View>
                    </View>
                    <Text className="text-white/60 text-xs mb-3 px-2">{pmSummary.band.advice}</Text>

                    {/* Min / Avg / Max chips with units explained */}
                    <View className="flex-row justify-between px-2 mb-1">
                      <View className="items-center flex-1">
                        <Text className="text-white/50 text-[10px] uppercase tracking-wider">Lowest</Text>
                        <Text className="text-green-300 text-base font-bold mt-0.5">{pmSummary.min}</Text>
                      </View>
                      <View className="items-center flex-1 border-x border-white/10">
                        <Text className="text-white/50 text-[10px] uppercase tracking-wider">Average</Text>
                        <Text className="text-white text-base font-bold mt-0.5">{pmSummary.avg}</Text>
                      </View>
                      <View className="items-center flex-1">
                        <Text className="text-white/50 text-[10px] uppercase tracking-wider">Highest</Text>
                        <Text className="text-orange-300 text-base font-bold mt-0.5">{pmSummary.max}</Text>
                      </View>
                    </View>
                    <Text className="text-white/40 text-[10px] text-center mb-2">measured in µg/m³ · safe limit is 60</Text>

                    <LineChart
                      data={{
                        labels: hourlyAqi.filter((_, i) => i % 4 === 0).map(h => formatHour(h.time).split(' ')[0]),
                        datasets: [
                          {
                            data: hourlyAqi.filter((_, i) => i % 4 === 0).map(h => Math.round(h.pm25))
                          }
                        ]
                      }}
                      width={Dimensions.get("window").width - 80}
                      height={180}
                      yAxisSuffix=""
                      withInnerLines={false}
                      chartConfig={{
                        backgroundColor: "transparent",
                        backgroundGradientFrom: "#ffffff",
                        backgroundGradientFromOpacity: 0,
                        backgroundGradientTo: "#ffffff",
                        backgroundGradientToOpacity: 0,
                        decimalPlaces: 0,
                        color: (opacity = 1) => `rgba(248, 113, 113, ${opacity})`,
                        labelColor: (opacity = 1) => `rgba(255, 255, 255, ${opacity * 0.7})`,
                        style: {
                          borderRadius: 16
                        },
                        propsForDots: {
                          r: "4",
                          strokeWidth: "2",
                          stroke: "#F87171"
                        }
                      }}
                      bezier
                      style={{
                        marginVertical: 8,
                        borderRadius: 16
                      }}
                    />
                  </View>
                )}

                {/* Conditions stats grid (UV, Feels like, Humidity, Wind, Pressure, Visibility) */}
                <StatsGrid
                  uvIndex={uvIndex}
                  feelsLike={feelsLike}
                  humidity={humidity}
                  windSpeed={windSpeed}
                  pressure={pressure}
                  visibility={visibility}
                />

                {/* AQI-driven lifestyle tips (mask, exercise, kids, ventilation, etc.) */}
                <LifestyleTips
                  aqi={aqi}
                  pm25={pm25}
                  pm10={pm10}
                  uv={uvIndex}
                  humidity={humidity}
                  windSpeed={windSpeed}
                />

                {/* Sun timeline — sunrise/sunset with current position */}
                <SunTimeline sunrise={sunrise} sunset={sunset} isDay={isDay} />

                {/* 7-Day Forecast */}
                {dailyForecast.length > 0 && (
                  <View className="mt-6 mx-6 bg-white/10 backdrop-blur-xl rounded-3xl p-6 border border-white/20">
                    <View className="flex-row items-center mb-6">
                      <Ionicons name="calendar-outline" size={24} color="white" />
                      <Text className="text-white font-bold text-lg ml-2">7-Day Forecast</Text>
                    </View>
                    
                    {dailyForecast.map((day, index) => {
                      const dayName = new Date(day.date).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
                      const dInfo = getWeatherInfo(day.weatherCode, true);
                      return (
                        <View key={index} className="flex-row items-center justify-between py-3 border-b border-white/10 last:border-0">
                          <Text className="text-white font-medium w-12">{index === 0 ? 'Today' : dayName}</Text>
                          <View className="flex-row items-center justify-center flex-1">
                            <Ionicons name={dInfo.icon as any} size={20} color="white" />
                            <Text className="text-white/60 text-xs ml-2 w-20 text-center">{dInfo.description}</Text>
                          </View>
                          <View className="flex-row items-center w-24 justify-end">
                            <Text className="text-white/80 font-medium mr-2">{Math.round(day.minTemp)}°</Text>
                            <View className="w-10 h-1 bg-white/20 rounded-full overflow-hidden">
                               <LinearGradient colors={['#38bdf8', '#fb923c']} className="w-full h-full" start={{x: 0, y: 0}} end={{x: 1, y: 0}} />
                            </View>
                            <Text className="text-white font-bold ml-2">{Math.round(day.maxTemp)}°</Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </>
            )}

            {/* Empty state */}
            {!loading && !weather && !error && (
              <View className="items-center justify-center mt-40">
                <Ionicons name="cloud-outline" size={80} color="rgba(255,255,255,0.5)" />
                <Text className="text-white/50 text-center mt-4 text-lg">
                  Search for a city to see the weather
                </Text>
              </View>
            )}
          </ScrollView>

          {/* AI Assistant — runs locally via Ollama, works offline */}
          {coords && (
            <AskTheAir lat={coords.lat} lon={coords.lon} city={city} />
          )}
        </LinearGradient>
      </ImageBackground>
    </View>
  );
}

const styles = StyleSheet.create({
  scaleText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 10,
    fontWeight: '500',
  },
  scaleValueText: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 10,
    fontWeight: '400',
  },
  scaleBarContainer: {
    height: 8,
    width: '100%',
    borderRadius: 4,
    position: 'relative',
  },
  scaleBar: {
    flex: 1,
    borderRadius: 4,
  },
  scalePointer: {
    position: 'absolute',
    top: -4,
    marginLeft: -8, // center the circle
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.5,
    shadowRadius: 2,
    elevation: 3,
  }
});