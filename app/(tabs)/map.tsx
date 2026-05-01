import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Dimensions, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MapContainer from '../../components/MapContainer';
import { ENDPOINTS } from '../../constants/API';

// Open-Meteo API Endpoints
const WEATHER_URL = "https://api.open-meteo.com/v1/forecast";
const AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";
const REVERSE_GEOCODING_URL = "https://nominatim.openstreetmap.org/reverse";
const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";

type LocationData = {
    latitude: number;
    longitude: number;
    name: string;
    temp: number | null;
    aqi: number | null;
    loading: boolean;
    error: string | null;
};

// CPCB National Air Quality Index categories (India)
const getAqiColor = (aqi: number | null) => {
    if (aqi === null) return { color: "#888",    label: "Unknown" };
    if (aqi <= 50)    return { color: "#009966", label: "Good" };
    if (aqi <= 100)   return { color: "#A3C853", label: "Satisfactory" };
    if (aqi <= 200)   return { color: "#FF9933", label: "Moderate" };
    if (aqi <= 300)   return { color: "#FF0000", label: "Poor" };
    if (aqi <= 400)   return { color: "#990033", label: "Very Poor" };
    return                   { color: "#660000", label: "Severe" };
};

export default function MapScreen() {
    const [searchQuery, setSearchQuery] = useState("");
    const [suggestions, setSuggestions] = useState<any[]>([]);
    const [showSuggestions, setShowSuggestions] = useState(false);
    const [searchTimeout, setSearchTimeout] = useState<any>(null);
    const [mapPoints, setMapPoints] = useState<any[]>([]);
    const [data, setData] = useState<LocationData>({
        latitude: 0,
        longitude: 0,
        name: "Locating...",
        temp: null,
        aqi: null,
        loading: true,
        error: null
    });

    const handleInputChange = (text: string) => {
        setSearchQuery(text);
        if (text.trim().length > 2) {
            if (searchTimeout) clearTimeout(searchTimeout);
            const timeout = setTimeout(async () => {
                try {
                    const res = await fetch(`${GEOCODING_URL}?name=${encodeURIComponent(text.trim())}&count=20`);
                    const geodata = await res.json();
                    if (geodata.results) {
                        const indianCities = geodata.results.filter((item: any) => 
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

    const handleSuggestionSelect = (item: any) => {
        setSearchQuery("");
        setShowSuggestions(false);
        Keyboard.dismiss();
        setData(prev => ({ ...prev, loading: true, error: null }));
        fetchDataForLocation(item.latitude, item.longitude);
    };

    const fetchDataForLocation = async (lat: number, lon: number) => {
        try {
            // 1. Get location name (wrap in its own try/catch so a reverse geocoding failure doesn't break the whole app)
            let cityName = "Location";
            try {
                const geocodeRes = await fetch(`${REVERSE_GEOCODING_URL}?lat=${lat}&lon=${lon}&format=json&zoom=10`, {
                    headers: { "User-Agent": "WeatherApp/1.0" }
                });
                if (geocodeRes.ok) {
                    const geocodeData = await geocodeRes.json();
                    cityName = geocodeData.address?.city ||
                        geocodeData.address?.town ||
                        geocodeData.address?.county ||
                        "View Map Location";
                }
            } catch (cityErr) {
                console.log("Reverse Geocoding failed", cityErr);
            }

            // 2. Get Weather
            const weatherRes = await fetch(`${WEATHER_URL}?latitude=${lat}&longitude=${lon}&current=temperature_2m`);
            if (!weatherRes.ok) throw new Error("Weather API failed");
            const weatherData = await weatherRes.json();
            const temp = weatherData.current?.temperature_2m || null;

            // 3. Get CPCB AQI from our backend (consistent with the rest of the app)
            let aqi = null;
            try {
                const aqiRes = await fetch(`${ENDPOINTS.ADVISORY}?lat=${lat}&lon=${lon}`);
                if (aqiRes.ok) {
                    const aqiData = await aqiRes.json();
                    aqi = aqiData?.aqi ?? null;
                }
            } catch (aqiErr) {
                console.log("AQI Error", aqiErr);
            }

            setData({
                latitude: lat,
                longitude: lon,
                name: cityName,
                temp,
                aqi,
                loading: false,
                error: null
            });

        } catch (e) {
            console.log("Map Fetch Error:", e);
            // Don't show full error to the user if it's just a network issue, just give a generic message
            setData(prev => ({ ...prev, loading: false, error: "Failed to load data. Please check your internet connection and try again." }));
        }
    };

    useEffect(() => {
        fetch(ENDPOINTS.MAP)
            .then(res => res.json())
            .then(res => setMapPoints(res.data || []))
            .catch(e => console.log("Failed to fetch Map Points", e));

        let isMounted = true;

        const initMapData = async () => {
            try {
                let { status } = await Location.requestForegroundPermissionsAsync();

                // If denied, fallback to New York immediately
                if (status !== 'granted') {
                    console.log("Location permission denied, using fallback");
                    if (isMounted) fetchDataForLocation(40.7128, -74.0060);
                    return;
                }

                // Add timeout for web to prevent infinite loading if location API hangs
                const locationPromise = Location.getCurrentPositionAsync({
                    accuracy: Location.Accuracy.Low,
                });

                const timeoutPromise = new Promise((resolve) => {
                    setTimeout(() => resolve("timeout"), 5000);
                });

                const result = await Promise.race([locationPromise, timeoutPromise]);

                if (result === "timeout" && isMounted) {
                    console.log("Location request timed out, using fallback");
                    fetchDataForLocation(40.7128, -74.0060);
                } else if (result && typeof result !== "string" && isMounted) {
                    const loc = result as Location.LocationObject;
                    fetchDataForLocation(loc.coords.latitude, loc.coords.longitude);
                }

            } catch (err) {
                console.log("Location fetch error, using fallback:", err);
                if (isMounted) fetchDataForLocation(40.7128, -74.0060);
            }
        };

        initMapData();

        return () => { isMounted = false; }
    }, []);

    const handleSearch = async () => {
        if (!searchQuery.trim()) return;
        Keyboard.dismiss();
        setData(prev => ({ ...prev, loading: true, error: null }));

        try {
            const geoUrl = `${GEOCODING_URL}?name=${encodeURIComponent(searchQuery.trim())}&count=1`;
            const geoRes = await fetch(geoUrl);
            const geoData = await geoRes.json();

            if (geoData.results && geoData.results.length > 0) {
                const { latitude, longitude } = geoData.results[0];
                fetchDataForLocation(latitude, longitude);
            } else {
                setData(prev => ({ ...prev, loading: false, error: "Location not found" }));
            }
        } catch (e) {
            setData(prev => ({ ...prev, loading: false, error: "Search failed" }));
        }
    };

    const aqiInfo = getAqiColor(data.aqi);

    return (
        <View style={styles.container}>
            {data.loading ? (
                <View style={styles.loadingContainer}>
                    <ActivityIndicator size="large" color="#4facfe" />
                    <Text style={styles.loadingText}>Loading Map...</Text>
                </View>
            ) : data.error ? (
                <View style={styles.errorContainer}>
                    <Ionicons name="warning" size={48} color="#FF6B6B" />
                    <Text style={styles.errorText}>{data.error}</Text>
                </View>
            ) : (
                <>
                    <MapContainer latitude={data.latitude} longitude={data.longitude} points={mapPoints} />

                    {/* Overlay Card */}
                    <SafeAreaView edges={['top']} style={styles.overlayContainer} pointerEvents="box-none">

                        {/* Search Bar inside map overlay */}
                        <View style={{ width: '100%', maxWidth: 400, zIndex: 50, elevation: 50, marginBottom: 15 }}>
                            <View style={[styles.searchBarContainer, { marginBottom: 0 }]}>
                                <Ionicons name="search" size={18} color="rgba(255,255,255,0.55)" />
                                <TextInput
                                    style={styles.searchInput}
                                    placeholder="Search any location..."
                                    placeholderTextColor="rgba(255,255,255,0.4)"
                                    value={searchQuery}
                                    onChangeText={handleInputChange}
                                    onSubmitEditing={handleSearch}
                                    returnKeyType="search"
                                />
                                {searchQuery.length > 0 && (
                                    <Pressable onPress={() => { setSearchQuery(""); setShowSuggestions(false); }}>
                                        <Ionicons name="close-circle" size={18} color="rgba(255,255,255,0.55)" />
                                    </Pressable>
                                )}
                            </View>

                            {/* Autocomplete Dropdown */}
                            {showSuggestions && suggestions.length > 0 && (
                                <View style={styles.autocompleteContainer}>
                                    {suggestions.map((item, index) => (
                                        <Pressable
                                            key={index}
                                            style={[styles.suggestionItem, index !== suggestions.length - 1 && styles.suggestionBorder]}
                                            onPress={() => handleSuggestionSelect(item)}
                                        >
                                            <Text style={styles.suggestionTitle}>{item.name}</Text>
                                            <Text style={styles.suggestionSubtitle}>
                                                {[item.admin1, item.country].filter(Boolean).join(", ")}
                                            </Text>
                                        </Pressable>
                                    ))}
                                </View>
                            )}
                        </View>

                        <View style={styles.infoCard}>
                            <Text style={styles.cityName}>{data.name}</Text>

                            <View style={styles.statsRow}>
                                <View style={styles.statBox}>
                                    <Text style={styles.statLabel}>Temperature</Text>
                                    <Text style={styles.statValue}>{data.temp !== null ? Math.round(data.temp) + '°C' : '--'}</Text>
                                </View>

                                <View style={styles.divider} />

                                <View style={styles.statBox}>
                                    <Text style={styles.statLabel}>AQI</Text>
                                    <View style={styles.aqiValueContainer}>
                                        <Text style={[styles.statValue, { color: aqiInfo.color }]}>
                                            {data.aqi !== null ? data.aqi : '--'}
                                        </Text>
                                        <View style={[styles.aqiIndicator, { backgroundColor: aqiInfo.color }]} />
                                    </View>
                                    <Text style={styles.aqiDesc}>{aqiInfo.label}</Text>
                                </View>
                            </View>
                        </View>
                    </SafeAreaView>
                </>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#0F172A',
    },
    map: {
        width: '100%',
        height: '100%',
    },
    loadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: '#0F172A',
    },
    loadingText: {
        marginTop: 12,
        color: 'rgba(255,255,255,0.6)',
        fontSize: 14,
    },
    errorContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
        backgroundColor: '#0F172A',
    },
    errorText: {
        marginTop: 10,
        color: '#FCA5A5',
        fontSize: 14,
        textAlign: 'center',
    },
    overlayContainer: {
        ...StyleSheet.absoluteFillObject,
        padding: 16,
        alignItems: 'center',
    },
    // Dark glass search bar (matches home screen card style)
    searchBarContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(15,23,42,0.85)',
        borderRadius: 16,
        paddingHorizontal: 14,
        paddingVertical: 10,
        width: '100%',
        maxWidth: 420,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.10)',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.4,
        shadowRadius: 16,
        elevation: 10,
    },
    searchInput: {
        flex: 1,
        marginLeft: 10,
        fontSize: 15,
        color: '#fff',
        height: '100%',
    },
    // Dark glass info card with floating live AQI
    infoCard: {
        backgroundColor: 'rgba(15,23,42,0.85)',
        borderRadius: 22,
        padding: 18,
        width: '100%',
        maxWidth: 420,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.10)',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.4,
        shadowRadius: 16,
        elevation: 8,
    },
    cityName: {
        fontSize: 20,
        fontWeight: '800',
        color: '#fff',
        marginBottom: 14,
        textAlign: 'center',
    },
    statsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-around',
    },
    statBox: {
        alignItems: 'center',
        flex: 1,
    },
    divider: {
        width: 1,
        height: 44,
        backgroundColor: 'rgba(255,255,255,0.10)',
    },
    statLabel: {
        fontSize: 10,
        color: 'rgba(255,255,255,0.55)',
        textTransform: 'uppercase',
        letterSpacing: 0.8,
        marginBottom: 6,
        fontWeight: '700',
    },
    statValue: {
        fontSize: 28,
        fontWeight: '900',
        color: '#fff',
    },
    aqiValueContainer: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    aqiIndicator: {
        width: 8,
        height: 8,
        borderRadius: 4,
        marginLeft: 6,
    },
    aqiDesc: {
        fontSize: 11,
        color: 'rgba(255,255,255,0.65)',
        marginTop: 4,
        fontWeight: '700',
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    markerContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        width: 50,
        height: 50,
        backgroundColor: 'rgba(255,255,255,0.7)',
        borderRadius: 25,
        borderWidth: 2,
        borderColor: '#000',
    },
    webPlaceholderContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: '#F8FAFC',
        width: '100%',
        height: '100%',
    },
    webPlaceholderText: {
        marginTop: 20,
        fontSize: 18,
        color: '#64748B',
        fontWeight: '500',
        textAlign: 'center',
        paddingHorizontal: 40,
    },
    autocompleteContainer: {
        position: 'absolute',
        top: '100%',
        left: 0,
        right: 0,
        marginTop: 5,
        backgroundColor: 'rgba(15,23,42,0.95)',
        borderRadius: 16,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.10)',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.4,
        shadowRadius: 16,
        elevation: 1000,
        zIndex: 1000,
    },
    suggestionItem: {
        paddingHorizontal: 14,
        paddingVertical: 12,
    },
    suggestionBorder: {
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(255,255,255,0.08)',
    },
    suggestionTitle: {
        fontSize: 14,
        fontWeight: '700',
        color: '#fff',
    },
    suggestionSubtitle: {
        fontSize: 11,
        color: 'rgba(255,255,255,0.5)',
        marginTop: 2,
    }
});
