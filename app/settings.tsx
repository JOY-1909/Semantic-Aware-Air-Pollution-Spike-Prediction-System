import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, Pressable, ScrollView, Switch, Alert, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ENDPOINTS } from '../constants/API';
import {
  showRealtimeNotification,
  clearRealtimeNotification,
  requestPermissions,
  scheduleDailyReport,
  cancelDailyReport,
  notificationsAvailable,
} from '../utils/notifications';

type UnitTemp = 'C' | 'F';
type UnitWind = 'kmh' | 'mph' | 'ms';
type UnitPressure = 'hPa' | 'inHg' | 'mmHg';
type UnitVisibility = 'km' | 'mi';

const STORAGE = {
  alertsSevere: 'pref_alerts_severe',
  alertsDaily: 'pref_alerts_daily',
  alertsRain: 'pref_alerts_rain',
  alertsRealtime: 'pref_alerts_realtime',
  unitTemp: 'pref_unit_temp',
  unitWind: 'pref_unit_wind',
  unitPressure: 'pref_unit_pressure',
  unitVisibility: 'pref_unit_visibility',
};

const Section = ({ title, children }: any) => (
  <View style={{ marginBottom: 24 }}>
    <Text style={{
      color: 'rgba(255,255,255,0.5)',
      fontSize: 11,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginBottom: 10,
      paddingHorizontal: 4,
    }}>
      {title}
    </Text>
    <View style={{
      backgroundColor: 'rgba(255,255,255,0.05)',
      borderRadius: 18,
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.08)',
      overflow: 'hidden',
    }}>
      {children}
    </View>
  </View>
);

const Row = ({ icon, iconColor, title, subtitle, right, isLast = false, onPress }: any) => {
  const Wrap: any = onPress ? Pressable : View;
  return (
    <Wrap
      onPress={onPress}
      style={{
        paddingHorizontal: 14,
        paddingVertical: 14,
        borderBottomWidth: isLast ? 0 : 1,
        borderColor: 'rgba(255,255,255,0.06)',
        flexDirection: 'row',
        alignItems: 'center',
      }}
    >
      {icon && (
        <View style={{
          width: 32, height: 32, borderRadius: 10,
          backgroundColor: (iconColor ?? '#A78BFA') + '22',
          alignItems: 'center', justifyContent: 'center',
          marginRight: 12,
        }}>
          <Ionicons name={icon} size={18} color={iconColor ?? '#A78BFA'} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={{ color: '#fff', fontSize: 14, fontWeight: '600' }}>{title}</Text>
        {subtitle && (
          <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11, marginTop: 2 }}>
            {subtitle}
          </Text>
        )}
      </View>
      {right}
    </Wrap>
  );
};

const UnitPicker = ({ value, options, onChange }: { value: string; options: { id: string; label: string }[]; onChange: (v: any) => void }) => (
  <View style={{ flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 10, padding: 2 }}>
    {options.map(opt => {
      const active = opt.id === value;
      return (
        <Pressable
          key={opt.id}
          onPress={() => onChange(opt.id)}
          style={{
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 8,
            backgroundColor: active ? 'rgba(167,139,250,0.25)' : 'transparent',
          }}
        >
          <Text style={{
            color: active ? '#fff' : 'rgba(255,255,255,0.55)',
            fontSize: 11,
            fontWeight: '700',
          }}>
            {opt.label}
          </Text>
        </Pressable>
      );
    })}
  </View>
);

export default function SettingsScreen() {
  const router = useRouter();

  const [alertsSevere, setAlertsSevere] = useState(true);
  const [alertsDaily, setAlertsDaily] = useState(true);
  const [alertsRain, setAlertsRain] = useState(false);
  const [alertsRealtime, setAlertsRealtime] = useState(false);

  const [unitTemp, setUnitTemp] = useState<UnitTemp>('C');
  const [unitWind, setUnitWind] = useState<UnitWind>('kmh');
  const [unitPressure, setUnitPressure] = useState<UnitPressure>('hPa');
  const [unitVisibility, setUnitVisibility] = useState<UnitVisibility>('km');

  const [backendStatus, setBackendStatus] = useState<'unknown' | 'ok' | 'error'>('unknown');

  useEffect(() => { (async () => {
    const s = await AsyncStorage.multiGet([
      STORAGE.alertsSevere, STORAGE.alertsDaily, STORAGE.alertsRain, STORAGE.alertsRealtime,
      STORAGE.unitTemp, STORAGE.unitWind, STORAGE.unitPressure, STORAGE.unitVisibility,
    ]);
    const map = Object.fromEntries(s);
    if (map[STORAGE.alertsSevere] !== null) setAlertsSevere(map[STORAGE.alertsSevere] === '1');
    if (map[STORAGE.alertsDaily] !== null) setAlertsDaily(map[STORAGE.alertsDaily] === '1');
    if (map[STORAGE.alertsRain] !== null) setAlertsRain(map[STORAGE.alertsRain] === '1');
    if (map[STORAGE.alertsRealtime] !== null) setAlertsRealtime(map[STORAGE.alertsRealtime] === '1');
    if (map[STORAGE.unitTemp]) setUnitTemp(map[STORAGE.unitTemp] as UnitTemp);
    if (map[STORAGE.unitWind]) setUnitWind(map[STORAGE.unitWind] as UnitWind);
    if (map[STORAGE.unitPressure]) setUnitPressure(map[STORAGE.unitPressure] as UnitPressure);
    if (map[STORAGE.unitVisibility]) setUnitVisibility(map[STORAGE.unitVisibility] as UnitVisibility);
  })(); }, []);

  const persistBool = (key: string, v: boolean) =>
    AsyncStorage.setItem(key, v ? '1' : '0').catch(() => {});

  const persistStr = (key: string, v: string) =>
    AsyncStorage.setItem(key, v).catch(() => {});

  const checkBackend = useCallback(async () => {
    setBackendStatus('unknown');
    try {
      const r = await fetch(ENDPOINTS.HEALTHZ, { signal: AbortSignal.timeout(4000) as any });
      setBackendStatus(r.ok ? 'ok' : 'error');
    } catch {
      setBackendStatus('error');
    }
  }, []);

  useEffect(() => { checkBackend(); }, [checkBackend]);

  const sw = (val: boolean, on: (v: boolean) => void) => (
    <Switch
      value={val}
      onValueChange={on}
      trackColor={{ false: 'rgba(255,255,255,0.15)', true: 'rgba(167,139,250,0.6)' }}
      thumbColor={val ? '#A78BFA' : '#94A3B8'}
    />
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#0F172A' }}>
      <LinearGradient colors={['#1E1B4B', '#0F172A']} style={{ flex: 1 }}>
        <SafeAreaView style={{ flex: 1 }} edges={['top']}>
          {/* Header */}
          <View style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 16,
            paddingVertical: 12,
          }}>
            <Pressable onPress={() => router.back()} hitSlop={12} style={{ padding: 6, marginRight: 6 }}>
              <Ionicons name="arrow-back" size={22} color="#fff" />
            </Pressable>
            <Text style={{ color: '#fff', fontSize: 22, fontWeight: '800' }}>Settings</Text>
          </View>

          <ScrollView
            contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
            showsVerticalScrollIndicator={false}
          >
            {/* Expo Go limitation banner — only shows when running in Expo Go */}
            {!notificationsAvailable() && (
              <View style={{
                marginBottom: 20,
                padding: 14,
                borderRadius: 14,
                backgroundColor: 'rgba(250, 204, 21, 0.10)',
                borderWidth: 1,
                borderColor: 'rgba(250, 204, 21, 0.35)',
                flexDirection: 'row',
                alignItems: 'flex-start',
              }}>
                <Ionicons name="information-circle" size={18} color="#FACC15" style={{ marginTop: 1 }} />
                <View style={{ marginLeft: 10, flex: 1 }}>
                  <Text style={{ color: '#FDE68A', fontSize: 12, fontWeight: '700', marginBottom: 4 }}>
                    Notifications disabled in Expo Go
                  </Text>
                  <Text style={{ color: 'rgba(253,230,138,0.85)', fontSize: 11, lineHeight: 16 }}>
                    Expo Go (SDK 53+) doesn't run notifications. Build a dev client to enable them:{' '}
                    <Text style={{ fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), fontSize: 10 }}>
                      npx expo run:android
                    </Text>
                    . Toggles below remain visible but won't fire until then.
                  </Text>
                </View>
              </View>
            )}

            {/* AQI ALERTS */}
            <Section title="AQI Alerts">
              <Row
                icon="warning"
                iconColor="#F87171"
                title="Severe AQI alerts"
                subtitle="Heads-up alert when CPCB AQI crosses 300"
                right={sw(alertsSevere, async (v) => {
                  setAlertsSevere(v);
                  persistBool(STORAGE.alertsSevere, v);
                  if (v) {
                    const granted = await requestPermissions();
                    if (!granted) {
                      Alert.alert('Permission needed', 'Allow notifications in your phone Settings.');
                      setAlertsSevere(false);
                      persistBool(STORAGE.alertsSevere, false);
                      return;
                    }
                    Alert.alert(
                      'Severe AQI alerts enabled',
                      'You\'ll get a heads-up notification whenever AQI crosses 300 in your tracked location.',
                    );
                  }
                  // No need to "fire now" — alert fires automatically from the
                  // home screen when fresh AQI data arrives.
                })}
              />
              <Row
                icon="calendar"
                iconColor="#FACC15"
                title="Daily AQI report"
                subtitle="Local notification every morning at 7 AM"
                right={sw(alertsDaily, async (v) => {
                  setAlertsDaily(v);
                  persistBool(STORAGE.alertsDaily, v);
                  if (v) {
                    const ok = await scheduleDailyReport();
                    if (!ok) {
                      Alert.alert('Permission needed', 'Allow notifications in your phone Settings.');
                      setAlertsDaily(false);
                      persistBool(STORAGE.alertsDaily, false);
                    }
                  } else {
                    await cancelDailyReport();
                  }
                })}
              />
              <Row
                icon="rainy"
                iconColor="#60A5FA"
                title="Rain washout alerts"
                subtitle="Notify when rain is forecast (improves AQI)"
                right={sw(alertsRain, v => { setAlertsRain(v); persistBool(STORAGE.alertsRain, v); })}
              />
              <Row
                icon="notifications"
                iconColor="#A78BFA"
                title="Real-time AQI notification"
                subtitle="Sticky Android notification — tap to open app · auto-refreshes"
                isLast
                right={sw(alertsRealtime, async (v) => {
                  // Optimistic UI update
                  setAlertsRealtime(v);
                  persistBool(STORAGE.alertsRealtime, v);

                  if (v) {
                    const granted = await requestPermissions();
                    if (!granted) {
                      Alert.alert(
                        'Permission needed',
                        'Notifications were not allowed. Enable them in your phone Settings → Apps → Air Quality ML → Notifications.',
                      );
                      setAlertsRealtime(false);
                      persistBool(STORAGE.alertsRealtime, false);
                      return;
                    }
                    const ok = await showRealtimeNotification();
                    if (!ok) {
                      Alert.alert(
                        'Could not post notification',
                        'Open the Home screen first so the app can detect your location, then come back and toggle this on.',
                      );
                      setAlertsRealtime(false);
                      persistBool(STORAGE.alertsRealtime, false);
                    }
                  } else {
                    await clearRealtimeNotification();
                  }
                })}
              />
            </Section>

            {/* UNITS */}
            <Section title="Units">
              <Row
                icon="thermometer"
                iconColor="#FB923C"
                title="Temperature"
                right={
                  <UnitPicker
                    value={unitTemp}
                    options={[{ id: 'C', label: '°C' }, { id: 'F', label: '°F' }]}
                    onChange={(v) => { setUnitTemp(v); persistStr(STORAGE.unitTemp, v); }}
                  />
                }
              />
              <Row
                icon="navigate"
                iconColor="#22D3EE"
                title="Wind speed"
                right={
                  <UnitPicker
                    value={unitWind}
                    options={[{ id: 'kmh', label: 'km/h' }, { id: 'mph', label: 'mph' }, { id: 'ms', label: 'm/s' }]}
                    onChange={(v) => { setUnitWind(v); persistStr(STORAGE.unitWind, v); }}
                  />
                }
              />
              <Row
                icon="speedometer"
                iconColor="#34D399"
                title="Air pressure"
                right={
                  <UnitPicker
                    value={unitPressure}
                    options={[{ id: 'hPa', label: 'hPa' }, { id: 'inHg', label: 'inHg' }, { id: 'mmHg', label: 'mmHg' }]}
                    onChange={(v) => { setUnitPressure(v); persistStr(STORAGE.unitPressure, v); }}
                  />
                }
              />
              <Row
                icon="eye"
                iconColor="#A78BFA"
                title="Visibility"
                isLast
                right={
                  <UnitPicker
                    value={unitVisibility}
                    options={[{ id: 'km', label: 'km' }, { id: 'mi', label: 'mi' }]}
                    onChange={(v) => { setUnitVisibility(v); persistStr(STORAGE.unitVisibility, v); }}
                  />
                }
              />
            </Section>

            {/* SYSTEM */}
            <Section title="System">
              <Row
                icon="pulse"
                iconColor={backendStatus === 'ok' ? '#4ADE80' : backendStatus === 'error' ? '#F87171' : '#94A3B8'}
                title="Backend status"
                subtitle={
                  backendStatus === 'ok' ? 'API reachable · Ollama + RAG ready' :
                  backendStatus === 'error' ? 'Backend unreachable — check Wi-Fi / firewall' :
                  'Checking…'
                }
                right={
                  <Pressable onPress={checkBackend} hitSlop={8}>
                    <Ionicons name="refresh" size={18} color="rgba(255,255,255,0.6)" />
                  </Pressable>
                }
              />
              <Row
                icon="cloud-done"
                iconColor="#60A5FA"
                title="Cache last-known data"
                subtitle="Frontend caches all responses for 24h offline use"
                right={<Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: 11 }}>Always on</Text>}
              />
              <Row
                icon="shield-checkmark"
                iconColor="#4ADE80"
                title="Local LLM"
                subtitle="Ask the Air uses Ollama gemma3:4b — no internet, no API keys"
                right={<Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: 11 }}>Privacy-first</Text>}
                isLast
              />
            </Section>

            {/* ABOUT */}
            <Section title="About">
              <Row
                icon="information-circle"
                iconColor="#A78BFA"
                title="Air Quality ML"
                subtitle="Final-year project · CPCB-grade AQI · v1.0.0"
              />
              <Row
                icon="document-text"
                iconColor="#22D3EE"
                title="API documentation"
                subtitle="Open Swagger UI in browser"
                onPress={() => Alert.alert('API docs', `Open this URL in your browser:\n\n${ENDPOINTS.HEALTHZ.replace('/healthz', '/docs')}`)}
              />
              <Row
                icon="help-circle"
                iconColor="#FACC15"
                title="CPCB methodology"
                subtitle="cpcb.nic.in/National-Air-Quality-Index"
                isLast
              />
            </Section>

            <Text style={{
              color: 'rgba(255,255,255,0.3)',
              fontSize: 10,
              textAlign: 'center',
              marginTop: 12,
            }}>
              Air Quality ML · v1.0.0
            </Text>
          </ScrollView>
        </SafeAreaView>
      </LinearGradient>
    </View>
  );
}
