import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, ScrollView, Pressable, ImageBackground, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { ENDPOINTS } from '../../constants/API';

const HEALTH_PROFILES = [
  { id: 'general',   title: 'General',           description: 'No specific health concerns.',                icon: 'person-outline',           color: '#4ADE80' },
  { id: 'sensitive', title: 'Sensitive',         description: 'Asthma, heart, or respiratory conditions.',   icon: 'medical-outline',          color: '#F87171' },
  { id: 'athlete',   title: 'Athlete',           description: 'Regular intense outdoor exercise.',           icon: 'fitness-outline',          color: '#60A5FA' },
  { id: 'children',  title: 'Children / Elderly', description: 'Children, seniors, or vulnerable groups.',    icon: 'shield-checkmark-outline', color: '#FACC15' },
];

type Advisory = {
  aqi: number;
  category: string;
  color: string;
  dominant_pollutant: string;
  general_advice: string;
  cautionary_statement: string;
  outdoor_activities: string;
  suggested_actions: string[];
  profile: string;
  profile_alert: boolean;
  pollutants: Record<string, number>;
};

type Theme = 'auto' | 'light' | 'dark';

const THEME_OPTIONS: { id: Theme; label: string; sublabel: string; icon: string }[] = [
  { id: 'auto',  label: 'Auto',  sublabel: 'Follows local sunrise/sunset', icon: 'contrast-outline' },
  { id: 'light', label: 'Light', sublabel: 'Always show day theme',        icon: 'sunny-outline' },
  { id: 'dark',  label: 'Dark',  sublabel: 'Always show night theme',      icon: 'moon-outline' },
];

export default function ProfileScreen() {
  const router = useRouter();
  const [selectedProfile, setSelectedProfile] = useState('general');
  const [advisory, setAdvisory] = useState<Advisory | null>(null);
  const [loading, setLoading] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>('auto');

  useFocusEffect(
    useCallback(() => {
      bootstrap();
    }, [])
  );

  const bootstrap = async () => {
    try {
      const saved = await AsyncStorage.getItem('user_health_profile');
      if (saved) setSelectedProfile(saved);
      const savedTheme = (await AsyncStorage.getItem('user_theme')) as Theme | null;
      if (savedTheme === 'auto' || savedTheme === 'light' || savedTheme === 'dark') {
        setTheme(savedTheme);
      }
    } catch {}

    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setError('Location permission required to personalise advice');
        return;
      }
      const loc = await Location.getCurrentPositionAsync({});
      const c = { lat: loc.coords.latitude, lon: loc.coords.longitude };
      setCoords(c);
      await fetchAdvisory(c.lat, c.lon, await getCurrentProfile());
    } catch (e: any) {
      setError(e?.message || 'Could not get location');
    }
  };

  const getCurrentProfile = async () => {
    const saved = await AsyncStorage.getItem('user_health_profile');
    return saved || 'general';
  };

  const fetchAdvisory = async (lat: number, lon: number, profile: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${ENDPOINTS.ADVISORY}?lat=${lat}&lon=${lon}&profile=${profile}`);
      if (!res.ok) throw new Error('Backend unreachable');
      const data: Advisory = await res.json();
      setAdvisory(data);
    } catch (e: any) {
      setError(e?.message || 'Could not load advisory');
      setAdvisory(null);
    } finally {
      setLoading(false);
    }
  };

  const saveProfile = async (id: string) => {
    setSelectedProfile(id);
    try { await AsyncStorage.setItem('user_health_profile', id); } catch {}
    if (coords) fetchAdvisory(coords.lat, coords.lon, id);
  };

  const saveTheme = async (t: Theme) => {
    setTheme(t);
    try { await AsyncStorage.setItem('user_theme', t); } catch {}
  };

  return (
    <View className="flex-1 bg-slate-950">
      <ImageBackground
        source={{ uri: 'https://images.unsplash.com/photo-1534067783941-51c9c23ecefd?q=80&w=1974&auto=format&fit=crop' }}
        className="flex-1"
        resizeMode="cover"
      >
        <LinearGradient colors={['rgba(2, 6, 23, 0.7)', 'rgba(2, 6, 23, 0.95)']} className="flex-1">
          <SafeAreaView className="flex-1 px-6">
            <ScrollView showsVerticalScrollIndicator={false}>

              {/* Top bar with settings button */}
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 12 }}>
                <Pressable
                  onPress={() => router.push('/settings')}
                  hitSlop={10}
                  style={{
                    width: 40, height: 40, borderRadius: 14,
                    backgroundColor: 'rgba(255,255,255,0.08)',
                    borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
                    alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  <Ionicons name="settings-outline" size={20} color="#CBD5E1" />
                </Pressable>
              </View>

              {/* Header */}
              <View className="mt-3 mb-6 items-center">
                <View className="w-20 h-20 rounded-full bg-blue-500/20 border-2 border-blue-400/50 items-center justify-center">
                  <Ionicons name="person" size={40} color="#60A5FA" />
                </View>
                <Text className="text-white text-2xl font-black mt-3">Health Profile</Text>
                <Text className="text-slate-400 text-center mt-2 px-4 text-xs">
                  Pick a profile and we'll personalise the CPCB advisory for your current location.
                </Text>
              </View>

              {/* Live AQI hero (if advisory loaded) */}
              {advisory && (
                <View
                  className="rounded-3xl p-5 mb-6 border"
                  style={{
                    backgroundColor: advisory.color + '15',
                    borderColor: advisory.color + '40',
                  }}
                >
                  <View className="flex-row justify-between items-start">
                    <View className="flex-1">
                      <Text className="text-slate-300 text-xs uppercase tracking-widest font-bold">Your air right now</Text>
                      <Text className="text-white text-4xl font-black mt-1" style={{ color: advisory.color }}>
                        {advisory.aqi}
                      </Text>
                      <Text className="text-white text-base font-semibold mt-1">{advisory.category}</Text>
                      <Text className="text-slate-400 text-xs mt-1">Dominant: {advisory.dominant_pollutant}</Text>
                    </View>
                    {advisory.profile_alert && (
                      <View className="bg-red-500/20 border border-red-400/50 rounded-full px-3 py-1 flex-row items-center">
                        <Ionicons name="warning" size={12} color="#FCA5A5" />
                        <Text className="text-red-300 text-xs ml-1 font-bold">Alert for you</Text>
                      </View>
                    )}
                  </View>
                  <Text className="text-slate-300 text-xs mt-3 leading-5">
                    {advisory.cautionary_statement}
                  </Text>
                </View>
              )}

              {loading && (
                <View className="items-center py-4">
                  <ActivityIndicator color="#60A5FA" />
                  <Text className="text-slate-400 text-xs mt-2">Updating advisory…</Text>
                </View>
              )}

              {error && !loading && (
                <View className="bg-red-500/10 border border-red-500/30 rounded-2xl p-3 mb-4">
                  <Text className="text-red-300 text-xs">{error}</Text>
                </View>
              )}

              {/* Theme picker — Auto / Light / Dark */}
              <View className="bg-white/5 rounded-3xl p-4 border border-white/10 mb-6">
                <View className="flex-row items-center mb-3">
                  <Ionicons name="color-palette-outline" size={18} color="#A78BFA" />
                  <Text className="text-white font-bold ml-2">Theme</Text>
                  <Text className="text-slate-500 text-[10px] ml-2">overrides day/night auto-mode</Text>
                </View>
                <View className="flex-row" style={{ gap: 8 }}>
                  {THEME_OPTIONS.map((opt) => {
                    const active = theme === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => saveTheme(opt.id)}
                        style={{
                          flex: 1,
                          paddingVertical: 12,
                          paddingHorizontal: 8,
                          borderRadius: 14,
                          backgroundColor: active ? 'rgba(167,139,250,0.18)' : 'rgba(255,255,255,0.04)',
                          borderWidth: 1,
                          borderColor: active ? 'rgba(167,139,250,0.5)' : 'rgba(255,255,255,0.08)',
                          alignItems: 'center',
                        }}
                      >
                        <Ionicons name={opt.icon as any} size={20} color={active ? '#A78BFA' : '#94A3B8'} />
                        <Text style={{
                          color: active ? '#fff' : '#CBD5E1',
                          fontWeight: '700',
                          fontSize: 13,
                          marginTop: 4,
                        }}>{opt.label}</Text>
                        <Text style={{
                          color: '#64748B',
                          fontSize: 9,
                          marginTop: 2,
                          textAlign: 'center',
                        }} numberOfLines={2}>{opt.sublabel}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Profile picker */}
              <View className="gap-y-3 mb-6">
                {HEALTH_PROFILES.map((profile) => {
                  const isSelected = selectedProfile === profile.id;
                  return (
                    <Pressable
                      key={profile.id}
                      onPress={() => saveProfile(profile.id)}
                      className={`p-4 rounded-3xl border-2 ${
                        isSelected ? 'bg-white/10 border-white/40' : 'bg-white/5 border-white/5'
                      }`}
                    >
                      <View className="flex-row items-center">
                        <View
                          className="w-11 h-11 rounded-2xl items-center justify-center"
                          style={{ backgroundColor: `${profile.color}20` }}
                        >
                          <Ionicons name={profile.icon as any} size={22} color={profile.color} />
                        </View>
                        <View className="ml-4 flex-1">
                          <Text className="text-white text-base font-bold">{profile.title}</Text>
                          <Text className="text-slate-400 text-[11px] mt-0.5">{profile.description}</Text>
                        </View>
                        {isSelected && <Ionicons name="checkmark-circle" size={22} color="#4ADE80" />}
                      </View>
                    </Pressable>
                  );
                })}
              </View>

              {/* Advisory body */}
              {advisory && (
                <>
                  <View className="bg-white/5 rounded-3xl p-5 border border-white/10 mb-4">
                    <View className="flex-row items-center mb-3">
                      <Ionicons name="information-circle" size={18} color="#60A5FA" />
                      <Text className="text-white font-bold ml-2">Recommendation</Text>
                    </View>
                    <Text className="text-slate-300 text-xs leading-5 mb-3">{advisory.general_advice}</Text>
                    <Text className="text-slate-400 text-xs leading-5 italic">{advisory.outdoor_activities}</Text>
                  </View>

                  <View className="bg-white/5 rounded-3xl p-5 border border-white/10 mb-4">
                    <View className="flex-row items-center mb-3">
                      <Ionicons name="checkmark-done" size={18} color="#4ADE80" />
                      <Text className="text-white font-bold ml-2">Suggested actions</Text>
                    </View>
                    {advisory.suggested_actions.map((action, idx) => (
                      <View key={idx} className="flex-row items-start mb-2">
                        <View className="w-1.5 h-1.5 rounded-full bg-emerald-400 mt-2 mr-2" />
                        <Text className="text-slate-300 text-xs leading-5 flex-1">{action}</Text>
                      </View>
                    ))}
                  </View>

                  {/* Pollutant breakdown */}
                  <View className="bg-white/5 rounded-3xl p-5 border border-white/10 mb-20">
                    <View className="flex-row items-center mb-3">
                      <Ionicons name="flask" size={18} color="#C084FC" />
                      <Text className="text-white font-bold ml-2">Pollutant breakdown</Text>
                    </View>
                    <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                      {Object.entries(advisory.pollutants).map(([k, v]) => (
                        <View key={k} className="bg-white/5 px-3 py-2 rounded-xl border border-white/10" style={{ minWidth: 70 }}>
                          <Text className="text-slate-400 text-[10px] font-bold">{k}</Text>
                          <Text className="text-white text-sm font-bold mt-0.5">{v}</Text>
                        </View>
                      ))}
                    </View>
                    <Text className="text-slate-500 text-[10px] mt-3">
                      CPCB NAQI · cpcb.nic.in/National-Air-Quality-Index
                    </Text>
                  </View>
                </>
              )}
            </ScrollView>
          </SafeAreaView>
        </LinearGradient>
      </ImageBackground>
    </View>
  );
}
