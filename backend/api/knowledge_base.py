"""
Air-quality knowledge base for RAG retrieval.

Each chunk is hand-curated, sourced from CPCB / WHO / ICMR / peer-reviewed
literature on Indian pollution. Kept short (~80–150 words) so the top-K
retrieval cleanly fits in a 4K-token prompt window without crowding out the
live sensor data.

Sources used (cited per chunk):
- CPCB:   Central Pollution Control Board, National Air Quality Index, 2014
- WHO:    WHO Global Air Quality Guidelines, 2021
- ICMR:   Indian Council of Medical Research advisories
- IIT-K:  IIT Kanpur Delhi air pollution source apportionment, 2016
- NASA:   NASA satellite observations of stubble burning
- Berkeley: Richard Muller PM2.5 = cigarette equivalence, Berkeley Earth, 2015
"""

KNOWLEDGE_CHUNKS = [
    # ─────────────────────────  CPCB STANDARD  ─────────────────────────
    {
        "id": "cpcb-naqi-formula",
        "title": "CPCB National AQI calculation formula",
        "tags": ["cpcb", "formula", "calculation"],
        "source": "CPCB National Air Quality Index, 2014",
        "content": (
            "India's National Air Quality Index (NAQI) was launched by CPCB in 2014 and uses "
            "linear interpolation between concentration breakpoints to compute a sub-index per "
            "pollutant: Ip = [(IHi - ILo) / (BPHi - BPLo)] × (Cp - BPLo) + ILo. The overall AQI "
            "is the maximum of the seven sub-indices (PM2.5, PM10, NO2, SO2, CO, O3, NH3). The "
            "pollutant achieving that maximum is called the 'dominant pollutant'. CPCB requires "
            "concentrations from at least three pollutants including either PM2.5 or PM10 for a "
            "valid AQI."
        ),
    },
    {
        "id": "cpcb-categories",
        "title": "CPCB AQI categories and meaning",
        "tags": ["cpcb", "categories"],
        "source": "CPCB National Air Quality Index, 2014",
        "content": (
            "CPCB defines six AQI bands. 0–50 is Good (minimal impact). 51–100 Satisfactory "
            "(minor breathing discomfort to sensitive people). 101–200 Moderate (breathing "
            "discomfort to people with lung disease, children, older adults). 201–300 Poor "
            "(prolonged exposure causes respiratory illness). 301–400 Very Poor (respiratory "
            "illness even on light exertion). 401+ Severe (serious health impacts on healthy "
            "people, possible mortality in patients). Indian AQI is generally stricter than "
            "US-EPA on PM10 because of CPCB's lower breakpoints reflecting Indian dust loads."
        ),
    },
    {
        "id": "cpcb-vs-us-epa",
        "title": "Why CPCB AQI differs from US EPA AQI",
        "tags": ["cpcb", "comparison", "international"],
        "source": "CPCB 2014 vs US EPA 2018 NAAQS",
        "content": (
            "An AQI value is meaningless without its scale. US EPA AQI uses different "
            "breakpoints than CPCB, especially for PM10. The same PM10 = 100 µg/m³ gives "
            "AQI 50 (Good) by CPCB but AQI ~73 (Moderate) by US EPA. Conversely, CPCB is more "
            "permissive on ozone and CO. This is why an Indian app should always report CPCB "
            "values, and why the same air can show 'Good' on AirVisual (US EPA scale) but "
            "'Satisfactory' on Sameer (CPCB scale)."
        ),
    },

    # ─────────────────────────  POLLUTANT SOURCES  ─────────────────────────
    {
        "id": "pm25-sources",
        "title": "PM2.5 sources and respiratory penetration",
        "tags": ["pm25", "sources", "health"],
        "source": "IIT Kanpur source apportionment, 2016; WHO 2021",
        "content": (
            "PM2.5 is fine particulate matter under 2.5 microns, small enough to penetrate "
            "deep into the alveoli and cross into the bloodstream. Major Indian sources are "
            "vehicle exhaust (diesel especially), biomass burning (cooking fires, stubble), "
            "coal-fired thermal power, and industrial emissions. WHO's 2021 guideline is "
            "5 µg/m³ annual mean — Indian metros routinely exceed this 10–20×. Long-term PM2.5 "
            "exposure raises risk of stroke, heart disease, lung cancer, and Type-2 diabetes."
        ),
    },
    {
        "id": "pm10-sources",
        "title": "PM10 sources and Indian dust drivers",
        "tags": ["pm10", "sources", "construction", "dust"],
        "source": "IIT Kanpur 2016; CPCB 2020",
        "content": (
            "PM10 (particles ≤ 10 µm) is dominated in Indian cities by road dust, construction "
            "and demolition activity, sand mining, and pre-monsoon dust storms from the Thar "
            "desert. Unlike PM2.5, PM10 deposits in upper airways and triggers asthma, "
            "rhinitis, and conjunctivitis rather than systemic effects. PM10 is the dominant "
            "pollutant in Indian metros most days outside winter, especially during summer "
            "(April–June) when dust loft is high and rainfall washout is absent."
        ),
    },
    {
        "id": "ozone-formation",
        "title": "Ground-level ozone is photochemical",
        "tags": ["o3", "ozone", "chemistry", "afternoon"],
        "source": "WHO Air Quality Guidelines 2021",
        "content": (
            "Ground-level ozone (O3) is not emitted directly. It forms when sunlight reacts "
            "with NOx (mostly vehicle exhaust) and volatile organic compounds (industrial "
            "solvents, paints, fuels). This is why ozone peaks 2–4 PM in cities, especially in "
            "summer, and is often the dominant pollutant when PM is moderate. Ozone irritates "
            "airways at >100 µg/m³ and triggers asthma. Counter-intuitively, ozone is often "
            "higher in suburbs than dense city centres because traffic-area NO scrubs ozone "
            "near sources."
        ),
    },
    {
        "id": "no2-sources",
        "title": "NO2: traffic and combustion",
        "tags": ["no2", "traffic", "vehicles"],
        "source": "CPCB; ICMR",
        "content": (
            "NO2 comes overwhelmingly from vehicle exhaust (especially diesel) and combustion "
            "in power plants and industry. In Indian cities NO2 spikes during morning and "
            "evening rush hours and falls on Sundays. Long-term NO2 exposure reduces lung "
            "function in children and increases asthma risk. NO2 also drives ozone formation, "
            "so high-traffic neighbourhoods can have low ozone but extreme NO2 directly above "
            "the road, while ozone is higher 2–5 km downwind."
        ),
    },
    {
        "id": "so2-sources",
        "title": "SO2: industrial sulfur emissions",
        "tags": ["so2", "industry", "coal"],
        "source": "CPCB; WHO 2021",
        "content": (
            "SO2 is mostly from coal-fired thermal power plants, oil refineries, brick kilns, "
            "and metal smelting. Indian SO2 concentrations are generally lower than NO2 in "
            "metro residential zones but can dominate near industrial belts (Singrauli, Korba, "
            "Talcher). SO2 reacts in atmosphere to form secondary sulfate aerosols — a "
            "significant fraction of winter PM2.5 in coal-burning regions. WHO 24-hour "
            "guideline is 40 µg/m³; CPCB 24-hour standard is 80 µg/m³."
        ),
    },
    {
        "id": "co-sources",
        "title": "CO: incomplete combustion",
        "tags": ["co", "combustion", "carbon-monoxide"],
        "source": "WHO 2021",
        "content": (
            "Carbon monoxide (CO) comes from incomplete combustion — older petrol vehicles, "
            "biomass cookstoves, two-stroke engines, and diesel generators. CO is colourless "
            "and odourless; it binds haemoglobin 200× stronger than oxygen, causing hypoxia. "
            "CPCB CO breakpoints are in mg/m³, not µg/m³ like other pollutants. CO peaks in "
            "tunnels, traffic jams, and indoors in homes using firewood or kerosene without "
            "ventilation."
        ),
    },
    {
        "id": "nh3-sources",
        "title": "NH3: agriculture and fertilizer",
        "tags": ["nh3", "ammonia", "agriculture"],
        "source": "CPCB; IIT Kanpur",
        "content": (
            "Ammonia (NH3) emissions in India come overwhelmingly from agriculture — fertilizer "
            "application, livestock waste, and biomass burning. NH3 is rarely the dominant "
            "AQI pollutant, but it reacts with NOx and SO2 to form secondary inorganic "
            "particulate matter (ammonium nitrate, ammonium sulfate), which is a major "
            "component of winter PM2.5 in north India. NH3 is highest near fertilizer plants "
            "and agricultural belts (Punjab, Haryana, UP, Bihar)."
        ),
    },

    # ─────────────────────────  SEASONAL PATTERNS  ─────────────────────────
    {
        "id": "delhi-winter-haze",
        "title": "Why Delhi's AQI peaks in October–January",
        "tags": ["delhi", "winter", "stubble", "inversion"],
        "source": "IIT Kanpur, NASA satellite observations",
        "content": (
            "Delhi's worst AQI period is October–January, driven by three converging factors. "
            "(1) Stubble burning across Punjab and Haryana (NASA MODIS/VIIRS hotspots peak in "
            "late October). (2) Thermal inversion: cold dense air traps pollution under a "
            "warmer layer. (3) Low wind speed and absence of monsoon washout. Diwali "
            "firecrackers add a 24-72h spike on top. PM2.5 24-hr averages of 400–800 µg/m³ "
            "are common in November Delhi, with AQI exceeding 500 (off the CPCB scale)."
        ),
    },
    {
        "id": "mumbai-coastal",
        "title": "Mumbai's coastal dispersion advantage",
        "tags": ["mumbai", "coastal", "wind"],
        "source": "CPCB Mumbai monitoring data",
        "content": (
            "Mumbai's annual average PM2.5 is roughly half of Delhi's because of strong "
            "sea-breeze ventilation. Westerly winds from the Arabian Sea disperse pollution "
            "inland during the day. Mumbai's worst pollution months are November–February "
            "(post-monsoon, before sea breezes strengthen) and during Diwali. The coastal "
            "advantage is offset by very high vehicle and construction-dust emissions; ozone "
            "is often the dominant pollutant in Mumbai outside winter."
        ),
    },
    {
        "id": "monsoon-washout",
        "title": "Monsoon rainfall scrubs PM",
        "tags": ["monsoon", "rain", "washout"],
        "source": "IMD, CPCB",
        "content": (
            "Heavy monsoon rainfall washes out particulate matter from the lower atmosphere "
            "via wet deposition. Indian metros see their lowest annual AQI during July–"
            "September. PM10 drops more dramatically than PM2.5 because larger particles are "
            "more efficiently scavenged by raindrops. Gas-phase pollutants (ozone, NO2) drop "
            "less because cloudy conditions also reduce photochemical formation, but solubility "
            "is lower for these gases. Post-monsoon air rebounds quickly as soil dust returns "
            "in October."
        ),
    },
    {
        "id": "diurnal-pattern",
        "title": "Diurnal AQI pattern in Indian cities",
        "tags": ["diurnal", "rush-hour", "morning", "evening"],
        "source": "CPCB continuous monitoring data",
        "content": (
            "Indian city AQI follows a predictable daily pattern. PM peaks twice: 7–10 AM "
            "(morning rush + nighttime mixing layer breaking up) and 6–10 PM (evening rush + "
            "cooking emissions + night-time inversion onset). The cleanest hours are typically "
            "1–5 AM (low traffic, deepest mixing layer) and 12–3 PM (high mixing, but ozone "
            "peaks then). For sensitive groups, scheduling outdoor activity around 11 AM is "
            "often the safest compromise — low PM, ozone not yet peaked."
        ),
    },
    {
        "id": "diwali-firecrackers",
        "title": "Diwali firecracker chemistry",
        "tags": ["diwali", "festival", "firecrackers"],
        "source": "CPCB Diwali monitoring reports",
        "content": (
            "Diwali firecrackers release barium nitrate, strontium nitrate, copper sulphate, "
            "potassium chlorate, sulfur, and aluminium powder. PM2.5 spikes 5–10× normal levels "
            "for 24–72 hours post-Diwali in north Indian cities, with metallic aerosols and SO2 "
            "as distinctive markers. Children with asthma show ER admissions spikes for 3–4 "
            "days after Diwali in CPCB-correlated hospital data. CPCB recommends 'green crackers' "
            "with 30% lower particulate emission, but compliance is patchy."
        ),
    },

    # ─────────────────────────  HEALTH & PROFILES  ─────────────────────────
    {
        "id": "asthma-thresholds",
        "title": "Asthma triggers and AQI",
        "tags": ["asthma", "sensitive", "respiratory"],
        "source": "ICMR; AIIMS pulmonology guidelines",
        "content": (
            "For people with asthma, AQI > 100 is a meaningful trigger threshold. PM2.5 above "
            "60 µg/m³ correlates with bronchodilator use spikes in Indian cohort studies. "
            "Ozone above 80 µg/m³ acutely worsens asthma symptoms within 1 hour of exposure. "
            "ICMR recommends asthmatics carry rescue inhalers any time CPCB AQI exceeds 100, "
            "avoid outdoor exercise above AQI 150, and use HEPA air purifiers indoors during "
            "high-PM events. N95 masks reduce inhaled PM by 70–95% if worn correctly."
        ),
    },
    {
        "id": "children-vulnerability",
        "title": "Why children are more vulnerable",
        "tags": ["children", "kids", "lung-development"],
        "source": "ICMR; WHO 2021",
        "content": (
            "Children are disproportionately harmed by air pollution because their lungs are "
            "still developing (alveolar growth continues until age ~8) and they breathe more "
            "air per kg body weight than adults. ICMR recommends limiting outdoor play above "
            "AQI 80 for children under 12 and above AQI 50 for those with asthma. School "
            "outdoor PE classes should be cancelled when CPCB AQI exceeds 200. Long-term "
            "childhood exposure correlates with reduced FEV1 (lung function) into adulthood."
        ),
    },
    {
        "id": "elderly-vulnerability",
        "title": "Elderly: cardiac and respiratory risk",
        "tags": ["elderly", "senior", "cardiac"],
        "source": "ICMR cardiac-pulmonary guidelines",
        "content": (
            "People over 65 face higher cardiac event risk during high-PM episodes. PM2.5 "
            "above 90 µg/m³ correlates with same-day myocardial infarction admissions in "
            "Indian hospital data. Above CPCB AQI 200, elderly with heart or lung disease "
            "should remain indoors with HEPA filtration. N95 masks may strain breathing in "
            "people with severe COPD; surgical masks offer minimal PM filtration but are "
            "easier to wear."
        ),
    },
    {
        "id": "athletes-aqi",
        "title": "Athletes: AQI and outdoor training",
        "tags": ["athlete", "exercise", "performance"],
        "source": "ACSM-India; sports medicine literature",
        "content": (
            "Athletes inhale 10–15× more air during training than at rest, magnifying pollutant "
            "dose proportionally. Outdoor running above AQI 100 is associated with measurable "
            "post-exercise FEV1 drop. Above AQI 150, indoor training is recommended. Ozone is "
            "especially harmful during exercise because deeper inhalation drives more O3 into "
            "the lower airways. Marathon and endurance training in Delhi during November–"
            "January can cause acute lung function decline equivalent to several months of "
            "passive smoking."
        ),
    },

    # ─────────────────────────  PROTECTION & MITIGATION  ─────────────────────────
    {
        "id": "mask-grading",
        "title": "Mask types: N95 vs N99 vs surgical",
        "tags": ["mask", "n95", "n99", "ffp2"],
        "source": "NIOSH, EN-149 standards",
        "content": (
            "N95 masks (NIOSH-certified) filter at least 95% of airborne particles ≥ 0.3 µm "
            "and are the standard recommendation above CPCB AQI 200. N99 (99%) and FFP3 (99%) "
            "offer more filtration but greater breathing resistance. FFP2 is the European "
            "equivalent of N95. Surgical masks and cloth masks provide near-zero PM2.5 "
            "filtration — they are designed to block droplets, not aerosols. A correctly "
            "fitted N95 reduces inhaled PM dose by 70–95%; a poorly fitted one only ~50%."
        ),
    },
    {
        "id": "hepa-purifiers",
        "title": "HEPA air purifiers and effective sizing",
        "tags": ["indoor", "purifier", "hepa", "filter"],
        "source": "AHAM, ICMR indoor air guidelines",
        "content": (
            "True HEPA filters remove 99.97% of particles ≥ 0.3 µm and are effective for PM2.5. "
            "Activated carbon filters add VOC and odour removal but don't help with PM. "
            "Ionizers (negative-ion generators) have weak PM removal and can produce ozone — "
            "avoid in living spaces. To choose a purifier, match Clean Air Delivery Rate (CADR) "
            "to room area: ≥ room area in sq ft × 1.0 for moderate pollution, × 1.5 for severe. "
            "Run continuously during high-PM episodes, not just when smell is detectable."
        ),
    },
    {
        "id": "indoor-ventilation",
        "title": "Cross-ventilation timing",
        "tags": ["indoor", "ventilation", "windows"],
        "source": "ICMR Indoor Air Quality Guidelines",
        "content": (
            "Indoor PM is typically 30–70% of outdoor PM with windows closed and a good HEPA "
            "purifier; closer to 80–100% with windows open. Open windows for cross-ventilation "
            "only when outdoor AQI is below 100. The best window is usually 11 AM–3 PM when "
            "the morning rush has dispersed and ozone hasn't yet peaked. Avoid morning rush-hour "
            "ventilation. Cooking exhausts (chimneys/range hoods) are essential — frying and "
            "tempering produce indoor PM2.5 spikes of 400+ µg/m³ in unventilated kitchens."
        ),
    },
    {
        "id": "cigarette-equivalence",
        "title": "PM2.5 to cigarette-smoking equivalence",
        "tags": ["cigarette", "exposure", "berkeley"],
        "source": "Richard Muller, Berkeley Earth, 2015",
        "content": (
            "A widely cited equivalence from Berkeley Earth: 22 µg/m³ of PM2.5 over 24 hours "
            "delivers a particulate dose roughly equivalent to one cigarette. So a day at "
            "Delhi's typical winter PM2.5 (~250 µg/m³) is comparable to passive-smoking ~11 "
            "cigarettes. This conversion is rough — cigarette smoke contains different "
            "chemistry — but it's a useful intuition pump. Healthcare communicators in India "
            "use the metric to convey the urgency of indoor protection during high-PM events."
        ),
    },
    {
        "id": "vehicle-bs6",
        "title": "BS-VI emission norms",
        "tags": ["vehicle", "emissions", "bs-vi", "regulation"],
        "source": "MoRTH; ARAI",
        "content": (
            "India transitioned to BS-VI vehicle emission norms in April 2020, skipping BS-V. "
            "BS-VI diesel limits NOx to 80 mg/km (BS-IV: 250 mg/km) and PM to 4.5 mg/km, a 5× "
            "improvement on BS-IV. Petrol BS-VI mandates particulate filters and a 25% NOx "
            "reduction. The fleet is still mixed because vehicles registered pre-2020 remain "
            "BS-IV. Mandatory scrappage of pre-2005 vehicles and retrofit programs reduce "
            "fleet-average emissions; effective on-road impact is visible in NO2 monitoring "
            "trends since 2021."
        ),
    },

    # ─────────────────────────  CITY-SPECIFIC  ─────────────────────────
    {
        "id": "bengaluru-ozone",
        "title": "Bengaluru: ozone-driven pollution",
        "tags": ["bengaluru", "bangalore", "ozone"],
        "source": "KSPCB; CSTEP studies",
        "content": (
            "Bengaluru's AQI is dominated by ground-level ozone, especially March–May when "
            "high temperatures drive photochemical formation. PM2.5 is typically lower than "
            "north Indian metros due to elevation (920 m), tree cover, and vehicular fleet "
            "renewal. However, dispersion is poor in valley pockets (Whitefield, Electronic "
            "City). Construction dust is a major secondary contributor as the metro and tech "
            "campuses expand. Bengaluru rarely exceeds CPCB AQI 200 except in dust-storm or "
            "burning events."
        ),
    },
    {
        "id": "kolkata-coal",
        "title": "Kolkata: coal and humidity",
        "tags": ["kolkata", "coal", "humidity"],
        "source": "WBPCB; IIT Kharagpur",
        "content": (
            "Kolkata's pollution is shaped by coal-burning industries (West Bengal thermal "
            "stations and brick kilns), high humidity, and old vehicle fleets. The "
            "Indo-Gangetic Plain channels pollution from upwind sources. Winter PM2.5 levels "
            "rival Delhi's on the worst days. Sulfate aerosols from coal are unusually "
            "prominent; SO2 sub-index is sometimes elevated. The Bay of Bengal moderates "
            "summer pollution via sea breezes but humidity boosts secondary particle formation."
        ),
    },
    {
        "id": "chennai-coastal",
        "title": "Chennai's marine boundary layer",
        "tags": ["chennai", "coastal", "marine"],
        "source": "TNPCB",
        "content": (
            "Chennai benefits from strong onshore winds most of the year, dispersing pollution "
            "inland and over the Bay of Bengal. PM2.5 annual averages are ~50% of Delhi's. "
            "Construction dust and diesel exhaust are the main local sources. The "
            "manufacturing belt south of the city (Sriperumbudur) elevates NO2 and SO2 in "
            "neighbouring suburbs. Tropical marine aerosols (sea salt, sulfate from ocean "
            "DMS) contribute a small natural background to PM10 not present in inland cities."
        ),
    },

    # ─────────────────────────  APP / DATA / METHODOLOGY  ─────────────────────────
    {
        "id": "monitoring-stations",
        "title": "CPCB continuous monitoring stations",
        "tags": ["cpcb", "monitoring", "stations"],
        "source": "CPCB CAAQMS",
        "content": (
            "CPCB operates a Continuous Ambient Air Quality Monitoring System (CAAQMS) network "
            "of ~400 stations across 250+ Indian cities. Stations report 15-minute averages "
            "for PM2.5, PM10, NO2, SO2, CO, O3, NH3, and meteorological parameters. Real-time "
            "data is published via the Sameer app and CPCB's portal. Coverage is uneven — "
            "tier-2 cities and rural areas often have a single station, leading to "
            "interpolation errors in hyperlocal AQI estimates."
        ),
    },
    {
        "id": "satellite-vs-ground",
        "title": "Satellite vs ground-station AQI",
        "tags": ["satellite", "modis", "sentinel"],
        "source": "NASA, ESA",
        "content": (
            "Satellite instruments like MODIS (NASA), Sentinel-5P TROPOMI (ESA), and INSAT-3DR "
            "(ISRO) measure column-integrated aerosol optical depth (AOD) and trace gases (NO2, "
            "SO2, CO). They give wide spatial coverage but represent the entire vertical column, "
            "not surface concentration. Models combine satellite AOD with surface-layer height "
            "estimates to derive PM2.5 maps where ground stations are absent. Such estimates "
            "are best used for trend analysis and source attribution, not regulatory compliance."
        ),
    },
    {
        "id": "personal-exposure",
        "title": "Personal exposure differs from station readings",
        "tags": ["exposure", "personal", "commute"],
        "source": "IIT Delhi indoor-outdoor exposure studies",
        "content": (
            "An individual's actual pollution dose can differ 5–10× from the nearest CPCB "
            "station reading depending on commute mode, time-of-day, and indoor environment. "
            "In-vehicle PM2.5 in Delhi rush hour averages 200–400 µg/m³ even when stations "
            "report 100. Auto-rickshaw passengers face the highest exposure (no AC filtering); "
            "AC car passengers the lowest. Time spent indoors with HEPA filtration can cut "
            "personal dose by 70–80% even on severe AQI days."
        ),
    },
    {
        "id": "windy-vs-calm",
        "title": "Wind speed and AQI dispersion",
        "tags": ["wind", "dispersion", "weather"],
        "source": "IMD; CPCB",
        "content": (
            "Wind speed strongly influences AQI: at 10+ km/h, primary pollutants disperse "
            "quickly and station readings drop within 30–60 minutes. Below 3 km/h (calm), "
            "pollution accumulates, especially with thermal inversion. North India winters "
            "feature persistent calm + inversion = AQI episodes. Wind direction matters too — "
            "north-westerly winds bring stubble smoke into Delhi NCR October–November; "
            "easterly winds bring industrial pollution from UP."
        ),
    },
    {
        "id": "rain-effect",
        "title": "Rainfall effect on AQI: short-term vs sustained",
        "tags": ["rain", "washout"],
        "source": "IMD",
        "content": (
            "A short shower (≤ 2 mm) has limited washout effect — it can even raise PM10 by "
            "lofting dust. Sustained rainfall (> 5 mm over an hour) effectively scrubs PM "
            "from the lower atmosphere; AQI drops 30–60% within 2 hours and stays low while "
            "humidity remains elevated. Post-rain ozone often spikes the next afternoon "
            "because cleared skies allow strong photochemical activity. Air purifiers can "
            "be turned to economy mode during sustained rain."
        ),
    },
]


def get_chunks() -> list[dict]:
    """All knowledge chunks."""
    return KNOWLEDGE_CHUNKS


def get_corpus_text() -> list[str]:
    """Just the searchable text per chunk (title + content) for embedding."""
    return [f"{c['title']}. {c['content']}" for c in KNOWLEDGE_CHUNKS]
