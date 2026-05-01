/**
 * API Configuration with auto-detected LAN IP for native (phone).
 *
 *  - On web (laptop browser):  always uses 127.0.0.1.
 *  - On native (Expo Go / dev client):
 *      1. Read the IP from Constants.expoConfig.hostUri (Metro host).
 *      2. If that IP is loopback (localhost / 127.0.0.1) — which happens with
 *         USB-tunnelled dev clients — fall back to FALLBACK_IP, so the app
 *         keeps working over Wi-Fi after the cable is unplugged.
 *  - Falls back to FALLBACK_IP if auto-detection fails (production builds, etc.).
 */

import { Platform } from "react-native";
import Constants from "expo-constants";

const FALLBACK_IP = "10.146.81.33"; // laptop's current LAN IP — update if Wi-Fi changes
const PORT = 8001;

function isUsableLanIp(host: string): boolean {
  if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return false;
  // Reject loopback — it only works over USB reverse-tunnel
  if (host.startsWith("127.")) return false;
  if (host === "0.0.0.0") return false;
  return true;
}

function detectHost(): string {
  if (Platform.OS === "web") return "127.0.0.1";

  const hostUri =
    (Constants.expoConfig as any)?.hostUri ??
    (Constants as any).expoGoConfig?.hostUri ??
    (Constants as any).manifest?.debuggerHost ??
    (Constants as any).manifest2?.extra?.expoGo?.debuggerHost ??
    "";
  const host = String(hostUri).split(":")[0];

  if (isUsableLanIp(host)) return host;

  // Reached here when:
  //   - hostUri was empty (production build)
  //   - hostUri was localhost / 127.* (USB-tunnelled dev client)
  // Either way, the LAN-IP fallback is the correct choice.
  return FALLBACK_IP;
}

const HOST = detectHost();

export const API_BASE_URL = `http://${HOST}:${PORT}`;

// Exposed for debugging — print this somewhere visible during dev
export const API_HOST_INFO = {
  host: HOST,
  platform: Platform.OS,
  fallbackUsed: HOST === FALLBACK_IP && Platform.OS !== "web",
};

export const ENDPOINTS = {
  PREDICT:    `${API_BASE_URL}/aqi/predict`,
  ANALYTICS:  `${API_BASE_URL}/aqi/analytics`,
  MAP:        `${API_BASE_URL}/aqi/map`,
  RANKINGS:   `${API_BASE_URL}/aqi/rankings`,
  ADVISORY:   `${API_BASE_URL}/aqi/advisory`,
  ALERTS:     `${API_BASE_URL}/aqi/alerts`,
  FORECAST:   `${API_BASE_URL}/aqi/forecast`,
  ASK:        `${API_BASE_URL}/aqi/ask`,
  HEALTHZ:    `${API_BASE_URL}/healthz`,
};
