"""
CPCB National Air Quality Index (NAQI) — calculation + health advisories.

Reference: Central Pollution Control Board, India
           https://cpcb.nic.in/National-Air-Quality-Index/

Formula (linear interpolation, official):
    Ip = [(IHi - ILo) / (BPHi - BPLo)] * (Cp - BPLo) + ILo
Overall AQI = max(sub-indices). The pollutant achieving that max is the
"dominant pollutant".
"""

from typing import Dict, List, Optional, Tuple


# (BP_low, BP_high, AQI_low, AQI_high) per pollutant
CPCB_BREAKPOINTS: Dict[str, List[Tuple[float, float, int, int]]] = {
    "pm25": [
        (0, 30, 0, 50),
        (31, 60, 51, 100),
        (61, 90, 101, 200),
        (91, 120, 201, 300),
        (121, 250, 301, 400),
        (251, 380, 401, 500),
    ],
    "pm10": [
        (0, 50, 0, 50),
        (51, 100, 51, 100),
        (101, 250, 101, 200),
        (251, 350, 201, 300),
        (351, 430, 301, 400),
        (431, 600, 401, 500),
    ],
    "no2": [
        (0, 40, 0, 50),
        (41, 80, 51, 100),
        (81, 180, 101, 200),
        (181, 280, 201, 300),
        (281, 400, 301, 400),
        (401, 800, 401, 500),
    ],
    "so2": [
        (0, 40, 0, 50),
        (41, 80, 51, 100),
        (81, 380, 101, 200),
        (381, 800, 201, 300),
        (801, 1600, 301, 400),
        (1601, 2400, 401, 500),
    ],
    # CO breakpoints are in mg/m³
    "co": [
        (0, 1.0, 0, 50),
        (1.1, 2.0, 51, 100),
        (2.1, 10, 101, 200),
        (10.1, 17, 201, 300),
        (17.1, 34, 301, 400),
        (34.1, 50, 401, 500),
    ],
    "o3": [
        (0, 50, 0, 50),
        (51, 100, 51, 100),
        (101, 168, 101, 200),
        (169, 208, 201, 300),
        (209, 748, 301, 400),
        (749, 1000, 401, 500),
    ],
    "nh3": [
        (0, 200, 0, 50),
        (201, 400, 51, 100),
        (401, 800, 101, 200),
        (801, 1200, 201, 300),
        (1201, 1800, 301, 400),
        (1801, 2400, 401, 500),
    ],
}

CPCB_COLORS = {
    "Good": "#009966",
    "Satisfactory": "#A3C853",
    "Moderate": "#FF9933",
    "Poor": "#FF0000",
    "Very Poor": "#990033",
    "Severe": "#660000",
}

POLLUTANT_LABELS = {
    "pm25": "PM2.5",
    "pm10": "PM10",
    "no2": "NO₂",
    "so2": "SO₂",
    "co": "CO",
    "o3": "O₃",
    "nh3": "NH₃",
}


def calculate_sub_index(concentration: float, pollutant: str) -> int:
    if pollutant not in CPCB_BREAKPOINTS or concentration is None:
        return 0
    if concentration < 0:
        return 0
    breakpoints = CPCB_BREAKPOINTS[pollutant]
    for bp_lo, bp_hi, aqi_lo, aqi_hi in breakpoints:
        if bp_lo <= concentration <= bp_hi:
            sub = ((aqi_hi - aqi_lo) / (bp_hi - bp_lo)) * (concentration - bp_lo) + aqi_lo
            return round(sub)
    if concentration > breakpoints[-1][1]:
        return 500
    return 0


def calculate_overall_aqi(pollutants: Dict[str, float]) -> Tuple[int, str, Dict[str, int]]:
    """Returns (overall_aqi, dominant_pollutant_key, sub_indices_dict)."""
    sub_indices: Dict[str, int] = {}
    for p, c in pollutants.items():
        if c is None:
            continue
        sub_indices[p] = calculate_sub_index(c, p)
    if not sub_indices:
        return 0, "unknown", {}
    overall = max(sub_indices.values())
    dominant = max(sub_indices, key=sub_indices.get)
    return overall, dominant, sub_indices


def get_aqi_category(aqi: int) -> str:
    if aqi <= 50:
        return "Good"
    if aqi <= 100:
        return "Satisfactory"
    if aqi <= 200:
        return "Moderate"
    if aqi <= 300:
        return "Poor"
    if aqi <= 400:
        return "Very Poor"
    return "Severe"


def get_cpcb_color(category: str) -> str:
    return CPCB_COLORS.get(category, "#8b95a5")


CPCB_HEALTH_ADVISORIES = {
    "Good": {
        "general_advice": "Air quality is satisfactory; pollution poses little or no risk.",
        "sensitive_groups_advice": "No precautions required.",
        "outdoor_activities": "Ideal conditions for all outdoor activities.",
        "cautionary_statement": "Enjoy your day outdoors.",
        "suggested_actions": [
            "Open windows for fresh air",
            "Great time for a run, walk, or cycle",
            "No mask required",
        ],
    },
    "Satisfactory": {
        "general_advice": "Air quality is acceptable; minor concern for very sensitive individuals.",
        "sensitive_groups_advice": "Sensitive people should consider reducing prolonged heavy outdoor exertion.",
        "outdoor_activities": "Most people can be outdoors normally.",
        "cautionary_statement": "May cause minor breathing discomfort to sensitive people.",
        "suggested_actions": [
            "Sensitive individuals should monitor symptoms",
            "Keep asthma inhalers handy",
            "Limit very long outdoor workouts if you have respiratory issues",
        ],
    },
    "Moderate": {
        "general_advice": "Sensitive groups may experience health effects; the general public is less affected.",
        "sensitive_groups_advice": "People with asthma, heart or lung disease should limit outdoor exertion.",
        "outdoor_activities": "Take more breaks during outdoor activity.",
        "cautionary_statement": "May cause breathing difficulty for those with lung conditions.",
        "suggested_actions": [
            "Reduce outdoor exertion if symptomatic",
            "Keep windows closed during peak hours",
            "Use an air purifier indoors",
            "Wear an N95 mask for long outdoor periods",
        ],
    },
    "Poor": {
        "general_advice": "Everyone may begin to experience health effects.",
        "sensitive_groups_advice": "People with respiratory disease should avoid outdoor exertion.",
        "outdoor_activities": "Avoid prolonged outdoor activities.",
        "cautionary_statement": "Prolonged exposure may cause respiratory illness.",
        "suggested_actions": [
            "Avoid outdoor exercise",
            "Keep windows and doors shut",
            "Use N95/N99 masks outdoors",
            "Run air purifiers on high",
            "Skip morning and evening walks",
        ],
    },
    "Very Poor": {
        "general_advice": "Health alert: everyone may experience serious health effects.",
        "sensitive_groups_advice": "Elderly, children and patients with heart or lung disease should remain indoors.",
        "outdoor_activities": "Avoid all outdoor physical activity.",
        "cautionary_statement": "Affects respiratory systems even on light exertion.",
        "suggested_actions": [
            "Stay indoors with windows sealed",
            "Run air purifiers at maximum",
            "Wear N95/N99 outdoors at all times",
            "Keep children and elderly strictly indoors",
            "Seek medical attention if symptoms worsen",
        ],
    },
    "Severe": {
        "general_advice": "Health emergency: the entire population is likely to be affected.",
        "sensitive_groups_advice": "Everyone, especially elderly and children, should avoid all outdoor activity.",
        "outdoor_activities": "All outdoor activities must stop. Schools should consider closing.",
        "cautionary_statement": "Serious health impacts possible even on healthy individuals.",
        "suggested_actions": [
            "Emergency: stay indoors at all times",
            "Seal all windows and doors",
            "Run multiple air purifiers if possible",
            "Wear N99 masks even at home if no purifier",
            "Avoid all physical exertion",
            "Seek immediate medical help for any symptoms",
        ],
    },
}


# Profile-specific tone & extra recommendations, layered on top of the
# CPCB-standard advice.
PROFILE_NOTES = {
    "general": {
        "label": "General",
        "warning_threshold": 150,
        "extra_actions": [],
    },
    "sensitive": {
        "label": "Sensitive (Asthma / Heart)",
        "warning_threshold": 50,
        "extra_actions": [
            "Carry your prescribed inhaler at all times",
            "Avoid traffic-heavy routes when commuting",
        ],
    },
    "athlete": {
        "label": "Athlete",
        "warning_threshold": 100,
        "extra_actions": [
            "Move workouts indoors when AQI > 100",
            "Hydrate well — pollution worsens with dehydration",
            "Avoid early-morning runs near roads (PM2.5 peaks)",
        ],
    },
    "children": {
        "label": "Children / Elderly",
        "warning_threshold": 80,
        "extra_actions": [
            "Children's lungs are still developing — limit outdoor play",
            "Schedule activities for late morning when pollution dips",
            "Ensure school routes avoid construction or traffic",
        ],
    },
}


def get_health_advisory(aqi: int, dominant_pollutant: str = "pm25", profile: str = "general") -> dict:
    category = get_aqi_category(aqi)
    base = CPCB_HEALTH_ADVISORIES[category]
    profile_info = PROFILE_NOTES.get(profile, PROFILE_NOTES["general"])

    actions = list(base["suggested_actions"])
    actions.extend(profile_info["extra_actions"])

    over_threshold = aqi > profile_info["warning_threshold"]

    return {
        "aqi": aqi,
        "category": category,
        "color": get_cpcb_color(category),
        "dominant_pollutant": POLLUTANT_LABELS.get(dominant_pollutant, dominant_pollutant.upper()),
        "general_advice": base["general_advice"],
        "sensitive_groups_advice": base["sensitive_groups_advice"],
        "outdoor_activities": base["outdoor_activities"],
        "cautionary_statement": base["cautionary_statement"],
        "suggested_actions": actions,
        "profile": profile_info["label"],
        "profile_alert": over_threshold,
        "calculation_method": "CPCB National Air Quality Index (India)",
        "reference": "https://cpcb.nic.in/National-Air-Quality-Index/",
    }
