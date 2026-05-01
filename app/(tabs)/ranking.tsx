import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import { FlatList, ImageBackground, Pressable, StyleSheet, Text, View, ActivityIndicator, ScrollView, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { ENDPOINTS } from '../../constants/API';

type RankRow = {
    rank: number;
    city: string;
    aqi: number;
    category: string;
    color: string;
    dominant_pollutant: string;
    pm25: number;
    pm10: number;
};

type TrendingCity = { name: string; searches: number; aqi: number };

export default function RankingScreen() {
    const [rankings, setRankings] = useState<RankRow[]>([]);
    const [trending, setTrending] = useState<TrendingCity[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [cached, setCached] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useFocusEffect(
        React.useCallback(() => {
            fetchAll();
        }, [])
    );

    const fetchAll = async () => {
        setLoading(true);
        setError(null);
        try {
            const [rankRes, analyticsRes] = await Promise.all([
                fetch(ENDPOINTS.RANKINGS),
                fetch(ENDPOINTS.ANALYTICS),
            ]);
            if (rankRes.ok) {
                const r = await rankRes.json();
                setRankings(r.data || []);
                setCached(!!r.cached);
            } else {
                setError('Could not reach the backend. Is the Python server running?');
            }
            if (analyticsRes.ok) {
                const a = await analyticsRes.json();
                setTrending(a.trending_cities || []);
            }
        } catch (e: any) {
            setError(e?.message || 'Network error');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    };

    const onRefresh = () => {
        setRefreshing(true);
        fetchAll();
    };

    const worst = rankings[0];
    const best = rankings[rankings.length - 1];

    const renderItem = ({ item }: { item: RankRow }) => (
        <View style={styles.row}>
            <View style={[styles.rankBadge, { backgroundColor: item.color + '22', borderColor: item.color + '80' }]}>
                <Text style={[styles.rankCell, { color: item.color }]}>{item.rank}</Text>
            </View>
            <View style={styles.cityCell}>
                <Text style={styles.cityText} numberOfLines={1}>{item.city}</Text>
                <Text style={styles.subText}>Dominant: {item.dominant_pollutant}</Text>
            </View>
            <View style={styles.aqiCell}>
                <Text style={[styles.aqiValue, { color: item.color }]}>{item.aqi}</Text>
                <Text style={[styles.categoryBadge, { color: item.color }]}>{item.category}</Text>
            </View>
        </View>
    );

    return (
        <View style={{ flex: 1, backgroundColor: '#0F172A' }}>
            <ImageBackground
                source={{ uri: 'https://images.unsplash.com/photo-1534067783941-51c9c23ecefd?q=80&w=1974&auto=format&fit=crop' }}
                style={{ flex: 1 }}
                resizeMode="cover"
            >
                <LinearGradient colors={['rgba(2,6,23,0.85)', 'rgba(2,6,23,0.95)']} style={{ flex: 1 }}>
                    <SafeAreaView style={{ flex: 1 }} edges={['top']}>
                        {/* Header */}
                        <View style={styles.header}>
                            <View>
                                <Text style={styles.headerTitle}>India AQI Rankings</Text>
                                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                                    <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#4ADE80', marginRight: 6 }} />
                                    <Text style={styles.headerSubtitle}>
                                        Live · CPCB methodology · {cached ? 'cached' : 'fresh'}
                                    </Text>
                                </View>
                            </View>
                            <Pressable style={styles.refreshBtn} onPress={onRefresh} disabled={refreshing}>
                                <Ionicons name="refresh" size={18} color="#CBD5E1" />
                            </Pressable>
                        </View>

                        {error && (
                            <View style={styles.errorBox}>
                                <Ionicons name="alert-circle" size={16} color="#F87171" />
                                <Text style={styles.errorText}>{error}</Text>
                            </View>
                        )}

                        {/* Worst / Best summary cards */}
                        {worst && best && (
                            <View style={styles.summaryRow}>
                                <View
                                    style={[
                                        styles.summaryCard,
                                        { borderColor: worst.color + '60', backgroundColor: worst.color + '14' },
                                    ]}
                                >
                                    <Text style={styles.summaryLabel}>Worst right now</Text>
                                    <Text style={styles.summaryCity}>{worst.city}</Text>
                                    <Text style={[styles.summaryAqi, { color: worst.color }]}>AQI {worst.aqi}</Text>
                                    <Text style={[styles.summaryCat, { color: worst.color }]}>{worst.category}</Text>
                                </View>
                                <View
                                    style={[
                                        styles.summaryCard,
                                        { borderColor: best.color + '60', backgroundColor: best.color + '14' },
                                    ]}
                                >
                                    <Text style={styles.summaryLabel}>Cleanest</Text>
                                    <Text style={styles.summaryCity}>{best.city}</Text>
                                    <Text style={[styles.summaryAqi, { color: best.color }]}>AQI {best.aqi}</Text>
                                    <Text style={[styles.summaryCat, { color: best.color }]}>{best.category}</Text>
                                </View>
                            </View>
                        )}

                        {/* Trending searches */}
                        {trending.length > 0 && (
                            <View style={styles.trendingSection}>
                                <View style={styles.trendingHeader}>
                                    <Ionicons name="flame" size={16} color="#FB923C" />
                                    <Text style={styles.trendingHeading}>Trending Searches (24h)</Text>
                                </View>
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.trendingScroll}>
                                    {trending.map((city, idx) => (
                                        <View key={idx} style={styles.trendCard}>
                                            <Text style={styles.trendCity} numberOfLines={1}>{city.name}</Text>
                                            <View style={styles.trendStats}>
                                                <View
                                                    style={[
                                                        styles.trendBadge,
                                                        { backgroundColor: city.aqi > 100 ? 'rgba(248,113,113,0.18)' : 'rgba(74,222,128,0.18)' },
                                                    ]}
                                                >
                                                    <Text style={[styles.trendAqi, { color: city.aqi > 100 ? '#F87171' : '#4ADE80' }]}>AQI {city.aqi}</Text>
                                                </View>
                                                <Text style={styles.trendCount}>{city.searches} searches</Text>
                                            </View>
                                        </View>
                                    ))}
                                </ScrollView>
                            </View>
                        )}

                        {/* Table headers */}
                        <View style={styles.tableHeader}>
                            <Text style={[styles.tableHeaderText, { width: 50, textAlign: 'center' }]}>#</Text>
                            <Text style={[styles.tableHeaderText, { flex: 1, paddingLeft: 12 }]}>City</Text>
                            <Text style={[styles.tableHeaderText, { width: 90, textAlign: 'right' }]}>AQI</Text>
                        </View>

                        {loading && rankings.length === 0 ? (
                            <View style={styles.loadingBox}>
                                <ActivityIndicator size="large" color="#A78BFA" />
                                <Text style={styles.loadingText}>Fetching live AQI for Indian cities…</Text>
                            </View>
                        ) : (
                            <FlatList
                                data={rankings}
                                keyExtractor={(item) => item.city}
                                renderItem={renderItem}
                                contentContainerStyle={styles.listContent}
                                showsVerticalScrollIndicator={false}
                                ItemSeparatorComponent={() => <View style={styles.separator} />}
                                refreshControl={
                                    <RefreshControl
                                        refreshing={refreshing}
                                        onRefresh={onRefresh}
                                        tintColor="#A78BFA"
                                        colors={['#A78BFA']}
                                    />
                                }
                            />
                        )}

                        <View style={styles.footer}>
                            <Text style={styles.footerText}>Source: Open-Meteo · Categorised per CPCB NAQI breakpoints</Text>
                        </View>
                    </SafeAreaView>
                </LinearGradient>
            </ImageBackground>
        </View>
    );
}

const styles = StyleSheet.create({
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 24,
        paddingTop: 8,
        paddingBottom: 16,
    },
    headerTitle: { fontSize: 26, fontWeight: '900', color: '#fff', letterSpacing: 0.3 },
    headerSubtitle: { fontSize: 11, color: 'rgba(255,255,255,0.6)' },
    refreshBtn: {
        backgroundColor: 'rgba(255,255,255,0.08)',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
    },
    errorBox: {
        marginHorizontal: 24,
        marginBottom: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: 'rgba(248,113,113,0.10)',
        borderColor: 'rgba(248,113,113,0.35)',
        borderWidth: 1,
        padding: 12,
        borderRadius: 14,
    },
    errorText: { color: '#FCA5A5', fontSize: 12, flex: 1 },
    summaryRow: {
        flexDirection: 'row',
        gap: 12,
        paddingHorizontal: 24,
        marginBottom: 16,
    },
    summaryCard: {
        flex: 1,
        padding: 14,
        borderRadius: 18,
        borderWidth: 1,
    },
    summaryLabel: {
        fontSize: 10,
        color: 'rgba(255,255,255,0.55)',
        textTransform: 'uppercase',
        letterSpacing: 0.5,
        fontWeight: '700',
    },
    summaryCity: { fontSize: 16, fontWeight: '700', color: '#fff', marginTop: 4 },
    summaryAqi: { fontSize: 24, fontWeight: '900', marginTop: 4 },
    summaryCat: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 2 },
    trendingSection: { marginBottom: 16 },
    trendingHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 24,
        marginBottom: 10,
    },
    trendingHeading: {
        fontSize: 11,
        fontWeight: '700',
        color: 'rgba(255,255,255,0.85)',
        marginLeft: 6,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    trendingScroll: { paddingHorizontal: 24, gap: 10, paddingBottom: 4 },
    trendCard: {
        backgroundColor: 'rgba(255,255,255,0.06)',
        padding: 12,
        borderRadius: 14,
        width: 150,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.10)',
    },
    trendCity: { fontSize: 13, fontWeight: '700', color: '#fff', marginBottom: 6 },
    trendStats: { flexDirection: 'column', gap: 4 },
    trendBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, alignSelf: 'flex-start' },
    trendAqi: { fontSize: 11, fontWeight: '800' },
    trendCount: { fontSize: 10, color: 'rgba(255,255,255,0.45)', fontWeight: '500' },
    tableHeader: {
        flexDirection: 'row',
        paddingHorizontal: 24,
        paddingVertical: 8,
    },
    tableHeaderText: {
        fontSize: 10,
        color: 'rgba(255,255,255,0.45)',
        fontWeight: '700',
        textTransform: 'uppercase',
        letterSpacing: 0.6,
    },
    listContent: { paddingHorizontal: 16, paddingBottom: 20 },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 12,
        backgroundColor: 'rgba(255,255,255,0.06)',
        borderRadius: 16,
        marginVertical: 4,
        marginHorizontal: 8,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.10)',
    },
    separator: { height: 2, backgroundColor: 'transparent' },
    rankBadge: {
        width: 38,
        height: 38,
        borderRadius: 12,
        borderWidth: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
    },
    rankCell: { fontSize: 15, fontWeight: '800' },
    cityCell: { flex: 1, paddingLeft: 12 },
    cityText: { fontSize: 15, fontWeight: '700', color: '#fff' },
    subText: { fontSize: 11, color: 'rgba(255,255,255,0.45)', marginTop: 2 },
    aqiCell: { width: 90, alignItems: 'flex-end' },
    aqiValue: { fontSize: 22, fontWeight: '900' },
    categoryBadge: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 2 },
    loadingBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
    loadingText: { color: 'rgba(255,255,255,0.6)', marginTop: 12, fontSize: 13 },
    footer: { padding: 16, alignItems: 'center' },
    footerText: { fontSize: 10, color: 'rgba(255,255,255,0.35)' },
});
