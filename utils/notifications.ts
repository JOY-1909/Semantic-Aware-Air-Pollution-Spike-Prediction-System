/**
 * Persistent AQI notification helpers.
 *
 * IMPORTANT: `expo-notifications` is loaded LAZILY via require() rather than
 * a top-level `import`. SDK 53+ removed remote-push support from Expo Go and
 * the module's auto-registration side-effect throws at import time when run
 * in Expo Go. By gating the require() behind a try/catch we keep the rest of
 * the app working — calls become no-ops with a friendly warning, and a real
 * dev build (`npx expo run:android`) lights everything up.
 */

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { ENDPOINTS } from '../constants/API';

const CHANNEL_ID = 'aqi-realtime';
const SEVERE_CHANNEL_ID = 'aqi-severe';
const DAILY_CHANNEL_ID = 'aqi-daily';

const NOTIF_IDENTIFIER = 'aqi-realtime-current';
const SEVERE_NOTIF_ID = 'aqi-severe-alert';
const DAILY_NOTIF_ID = 'aqi-daily-report';

const STORAGE_LAST_LOCATION = 'last_known_location';
const STORAGE_LAST_SEVERE = 'last_severe_alerted_aqi';

export type LastLocation = { lat: number; lon: number; name: string };

// Expo Go in SDK 53+ doesn't support expo-notifications. Detect once.
const isExpoGo = (Constants as any).appOwnership === 'expo' ||
  (Constants as any).executionEnvironment === 'storeClient';

// Lazy-loaded module reference. null = load failed / unavailable.
let _notifModule: any | null | undefined = undefined; // undefined = not yet attempted
let _handlerSet = false;

function getNotifs(): any | null {
  if (_notifModule !== undefined) return _notifModule;
  if (isExpoGo) {
    // Don't even try to load the module in Expo Go — its DevicePushTokenAutoRegistration
    // side-effect file will throw on SDK 53+.
    if (__DEV__) {
      console.warn(
        '[notifications] expo-notifications is unavailable in Expo Go (SDK 53+). ' +
        'Build a dev client (`npx expo run:android`) to enable real notifications.',
      );
    }
    _notifModule = null;
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-notifications');
    if (!_handlerSet) {
      try {
        mod.setNotificationHandler({
          handleNotification: async () => ({
            shouldShowAlert: false,
            shouldPlaySound: false,
            shouldSetBadge: false,
            shouldShowBanner: false,
            shouldShowList: true,
          }),
        });
        _handlerSet = true;
      } catch {}
    }
    _notifModule = mod;
    return mod;
  } catch (e) {
    if (__DEV__) console.warn('[notifications] expo-notifications unavailable:', e);
    _notifModule = null;
    return null;
  }
}


// ─────────────────────────  CHANNELS  ─────────────────────────

export async function setupAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const N = getNotifs();
  if (!N) return;
  try {
    await N.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Real-time AQI',
      description: 'Persistent ongoing notification showing current air quality',
      importance: N.AndroidImportance.LOW,
      showBadge: false,
      sound: null,
      enableVibrate: false,
      lockscreenVisibility: N.AndroidNotificationVisibility.PUBLIC,
    });
    await N.setNotificationChannelAsync(SEVERE_CHANNEL_ID, {
      name: 'Severe AQI Alerts',
      description: 'Urgent alert when AQI crosses 300 (Very Poor / Severe)',
      importance: N.AndroidImportance.HIGH,
      enableVibrate: true,
      lockscreenVisibility: N.AndroidNotificationVisibility.PUBLIC,
    });
    await N.setNotificationChannelAsync(DAILY_CHANNEL_ID, {
      name: 'Daily AQI Report',
      description: 'Daily summary of air quality at 7 AM',
      importance: N.AndroidImportance.DEFAULT,
      enableVibrate: false,
      lockscreenVisibility: N.AndroidNotificationVisibility.PUBLIC,
    });
  } catch {}
}


// ─────────────────────────  PERMISSIONS  ─────────────────────────

export async function requestPermissions(): Promise<boolean> {
  const N = getNotifs();
  if (!N) return false;
  try {
    const settings = await N.getPermissionsAsync();
    if (settings.granted) return true;
    if (settings.canAskAgain === false) return false;
    const req = await N.requestPermissionsAsync({
      android: {},
      ios: { allowAlert: true, allowSound: false, allowBadge: false },
    });
    return !!req.granted;
  } catch {
    return false;
  }
}


// True when notifications are actually usable on this build.
export function notificationsAvailable(): boolean {
  return getNotifs() !== null;
}


// ─────────────────────────  LOCATION CACHE  ─────────────────────────

export async function saveLastLocation(loc: LastLocation): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_LAST_LOCATION, JSON.stringify(loc));
  } catch {}
}

export async function getLastLocation(): Promise<LastLocation | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_LAST_LOCATION);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}


// ─────────────────────────  REALTIME (sticky tray)  ─────────────────────────

type AdvisoryPayload = {
  aqi: number;
  category: string;
  color: string;
  dominant_pollutant: string;
};

async function fetchCurrentAqi(loc: LastLocation, profile = 'general'): Promise<AdvisoryPayload | null> {
  // Older React Native runtimes may not have AbortSignal.timeout — use the
  // AbortController dance instead, which is supported everywhere.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const url = `${ENDPOINTS.ADVISORY}?lat=${loc.lat}&lon=${loc.lon}&profile=${profile}`;
  try {
    if (__DEV__) console.log('[notifications] fetching', url);
    const r = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!r.ok) {
      if (__DEV__) console.log('[notifications] HTTP', r.status, 'from', url);
      return null;
    }
    const data = await r.json();
    if (__DEV__) console.log('[notifications] got AQI', data?.aqi, data?.category);
    return data;
  } catch (e) {
    clearTimeout(timer);
    if (__DEV__) console.log('[notifications] fetch failed:', String(e), 'url:', url);
    return null;
  }
}


export async function showRealtimeNotification(loc?: LastLocation, profile = 'general'): Promise<boolean> {
  const N = getNotifs();
  if (!N) return false;
  const granted = await requestPermissions();
  if (!granted) return false;
  await setupAndroidChannel();

  const location = loc ?? (await getLastLocation());
  if (!location) return false;

  const data = await fetchCurrentAqi(location, profile);
  const aqi = data?.aqi ?? '--';
  const category = data?.category ?? 'No data';
  const dom = data?.dominant_pollutant ?? '';

  const title = `AQI ${aqi} · ${category} — ${location.name}`;
  const body = dom
    ? `Dominant pollutant: ${dom} · CPCB methodology · tap to open app`
    : 'Tap to open app for full advisory';

  try {
    await N.scheduleNotificationAsync({
      identifier: NOTIF_IDENTIFIER,
      content: {
        title,
        body,
        data: { kind: 'aqi-realtime', lat: location.lat, lon: location.lon, ts: Date.now() },
        ...(Platform.OS === 'android'
          ? {
              sticky: true,
              autoDismiss: false,
              color: data?.color ?? '#A78BFA',
              priority: N.AndroidNotificationPriority.LOW,
            }
          : {}),
      },
      trigger: Platform.OS === 'android' ? { channelId: CHANNEL_ID } : null,
    });
    return true;
  } catch {
    return false;
  }
}


export async function clearRealtimeNotification(): Promise<void> {
  const N = getNotifs();
  if (!N) return;
  try {
    await N.dismissNotificationAsync(NOTIF_IDENTIFIER);
    await N.cancelScheduledNotificationAsync(NOTIF_IDENTIFIER);
  } catch {}
}


export async function refreshRealtimeIfEnabled(): Promise<void> {
  try {
    const enabled = await AsyncStorage.getItem('pref_alerts_realtime');
    if (enabled === '1') {
      await showRealtimeNotification();
    } else {
      await clearRealtimeNotification();
    }
  } catch {}
}


// ─────────────────────────  SEVERE AQI ALERT (> 300)  ─────────────────────────

export async function maybeFireSevereAlert(
  aqi: number | null | undefined,
  location: LastLocation | null,
  category: string,
  dominantPollutant: string,
): Promise<void> {
  const N = getNotifs();
  if (!N) return;
  try {
    const enabled = await AsyncStorage.getItem('pref_alerts_severe');
    if (enabled !== '1') return;
    if (!location || aqi == null) return;

    if (aqi <= 300) {
      await AsyncStorage.removeItem(STORAGE_LAST_SEVERE);
      return;
    }

    const lastRaw = await AsyncStorage.getItem(STORAGE_LAST_SEVERE);
    const last = lastRaw ? Number.parseInt(lastRaw, 10) : 0;
    if (last && Math.abs(aqi - last) < 30) return;

    const granted = await requestPermissions();
    if (!granted) return;
    await setupAndroidChannel();

    await N.scheduleNotificationAsync({
      identifier: SEVERE_NOTIF_ID,
      content: {
        title: `⚠️ Severe AQI in ${location.name}`,
        body: `AQI ${aqi} (${category}). Dominant: ${dominantPollutant}. Stay indoors and wear an N95 mask if you must go out.`,
        data: { kind: 'aqi-severe', aqi, lat: location.lat, lon: location.lon },
        ...(Platform.OS === 'android'
          ? { priority: N.AndroidNotificationPriority.HIGH, color: '#F87171' }
          : {}),
      },
      trigger: Platform.OS === 'android' ? { channelId: SEVERE_CHANNEL_ID } : null,
    });

    await AsyncStorage.setItem(STORAGE_LAST_SEVERE, String(aqi));
  } catch {}
}


// ─────────────────────────  DAILY AQI REPORT (7 AM)  ─────────────────────────

export async function scheduleDailyReport(): Promise<boolean> {
  const N = getNotifs();
  if (!N) return false;
  try {
    const granted = await requestPermissions();
    if (!granted) return false;
    await setupAndroidChannel();

    await N.cancelScheduledNotificationAsync(DAILY_NOTIF_ID).catch(() => {});

    await N.scheduleNotificationAsync({
      identifier: DAILY_NOTIF_ID,
      content: {
        title: '🌤️ Today\'s AQI report',
        body: 'Tap to view your CPCB-graded forecast and best outdoor window.',
        data: { kind: 'aqi-daily' },
        ...(Platform.OS === 'android' ? { color: '#A78BFA' } : {}),
      },
      trigger: {
        type: N.SchedulableTriggerInputTypes?.DAILY ?? 'daily',
        hour: 7,
        minute: 0,
        ...(Platform.OS === 'android' ? { channelId: DAILY_CHANNEL_ID } : {}),
      },
    });
    return true;
  } catch {
    return false;
  }
}


export async function cancelDailyReport(): Promise<void> {
  const N = getNotifs();
  if (!N) return;
  try {
    await N.cancelScheduledNotificationAsync(DAILY_NOTIF_ID);
  } catch {}
}


export async function reconcileSchedules(): Promise<void> {
  try {
    const daily = await AsyncStorage.getItem('pref_alerts_daily');
    if (daily === '1') {
      await scheduleDailyReport();
    } else {
      await cancelDailyReport();
    }
  } catch {}
}
