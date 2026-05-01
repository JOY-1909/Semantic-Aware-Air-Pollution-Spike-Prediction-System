"""
Pydantic response schemas for the Air Quality ML API.

These give clients a typed contract and let FastAPI auto-generate accurate
OpenAPI / Swagger docs at /docs. Kept loose (most fields Optional) so they
remain backward-compatible with the existing frontend.
"""

from typing import Optional
from pydantic import BaseModel, Field


# ─────────────────────────  Shared blocks  ─────────────────────────

class CPCBBlock(BaseModel):
    cpcb_aqi: int = Field(..., description="CPCB AQI sub-index (max across pollutants)")
    category: str = Field(..., description="Good / Satisfactory / Moderate / Poor / Very Poor / Severe")
    color: str = Field(..., description="Official CPCB hex colour for the category")
    dominant_pollutant: str = Field(..., description="Pollutant whose sub-index is the maximum")
    dominant_key: str
    sub_indices: dict[str, int] = Field(..., description="Sub-index per pollutant key")


class ConfidenceBlock(BaseModel):
    range_low: float
    range_high: float
    uncertainty_pct: float
    score: float


class ConfidenceWrapper(BaseModel):
    xgboost: ConfidenceBlock
    lstm: ConfidenceBlock
    horizon_hours: int
    methodology: str


class FeatureImpact(BaseModel):
    name: str
    impact: int
    color: str


# ─────────────────────────  /aqi/live  ─────────────────────────

class LiveAQIResponse(BaseModel):
    city: str
    source: str
    aqi: Optional[int]
    cpcb: CPCBBlock
    pm25: Optional[float]
    pm10: Optional[float]


# ─────────────────────────  /aqi/predict  ─────────────────────────

class PredictResponse(BaseModel):
    city: str
    current_aqi: Optional[int] = None
    cpcb: CPCBBlock
    # forecast_24h includes legacy keys (xgboost, lstm) plus all_models +
    # active_model from the registry. Loose dict so the schema doesn't break
    # when we add models.
    forecast_24h: dict
    confidence: ConfidenceWrapper
    feature_impact: list[FeatureImpact]
    features_used: dict[str, float]


# ─────────────────────────  /aqi/analytics  ─────────────────────────

class TrendingCity(BaseModel):
    name: str
    searches: int
    aqi: int


class AnalyticsResponse(BaseModel):
    trending_cities: list[TrendingCity]


# ─────────────────────────  /aqi/rankings  ─────────────────────────

class RankingRow(BaseModel):
    rank: int
    city: str
    aqi: int
    category: str
    color: str
    dominant_pollutant: str
    pm25: float
    pm10: float


class RankingsResponse(BaseModel):
    cached: bool
    data: list[RankingRow]


# ─────────────────────────  /aqi/alerts  ─────────────────────────

class AlertItem(BaseModel):
    level: str = Field(..., description="warning | alert | emergency")
    title: str
    city: str
    aqi: int
    category: str
    color: str
    dominant_pollutant: str
    message: str


class AlertsResponse(BaseModel):
    count: int
    alerts: list[AlertItem]


# ─────────────────────────  /aqi/advisory  ─────────────────────────

class AdvisoryResponse(BaseModel):
    aqi: int
    category: str
    color: str
    dominant_pollutant: str
    general_advice: str
    sensitive_groups_advice: str
    outdoor_activities: str
    cautionary_statement: str
    suggested_actions: list[str]
    profile: str
    profile_alert: bool
    pollutants: dict[str, float]
    sub_indices: dict[str, int]
    calculation_method: str
    reference: str


# ─────────────────────────  /aqi/forecast  ─────────────────────────

class HourlyPoint(BaseModel):
    time: str
    aqi: int
    category: str
    color: str
    pm25: float
    pm10: float
    dominant_pollutant: Optional[str] = None


class DailyPoint(BaseModel):
    date: str
    peak_aqi: int
    avg_aqi: int
    peak_category: str
    peak_color: str
    avg_category: str
    avg_color: str
    peak_hour: str
    dominant_pollutant: Optional[str] = None


class BestWindow(BaseModel):
    start: str
    end: str
    start_label: str
    end_label: str
    duration_hours: int
    avg_aqi: int
    category: str
    color: str


class ForecastResponse(BaseModel):
    cached: bool
    lat: float
    lon: float
    timezone: str
    days: int
    hourly: list[HourlyPoint]
    daily: list[DailyPoint]
    best_outdoor_window: Optional[BestWindow]


# ─────────────────────────  /aqi/ask (RAG)  ─────────────────────────

class Citation(BaseModel):
    id: str
    title: str
    source: str
    score: float


class AskContext(BaseModel):
    aqi: Optional[int] = None
    category: Optional[str] = None
    dominant_pollutant: Optional[str] = None
    profile: str
    reason: Optional[str] = None


class AskResponse(BaseModel):
    answer: str
    source: str = Field(..., description="ollama | guardrail | fallback | error")
    model: str
    citations: list[Citation] = []
    context: AskContext


# ─────────────────────────  /healthz, /aqi/rag-status  ─────────────────────────

class HealthzResponse(BaseModel):
    status: str
    db: str
    models_loaded: bool
    rankings_cache_age_s: Optional[int]
    timestamp: str


class RAGStatusResponse(BaseModel):
    loaded: bool
    chunk_count: int
    embedding_model: str
    matrix_shape: Optional[list[int]]
    cache_exists: bool
