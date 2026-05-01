import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

/**
 * Native map container that uses Leaflet + OpenStreetMap inside a WebView.
 * No Google Maps API key required — works in any dev build out of the box.
 */

type Props = {
  latitude: number;
  longitude: number;
  points?: { lat: number; lon: number; aqi: number; city: string }[];
};

const aqiColor = (aqi: number) => {
  if (aqi <= 50)  return '#009966';
  if (aqi <= 100) return '#A3C853';
  if (aqi <= 200) return '#FF9933';
  if (aqi <= 300) return '#FF0000';
  if (aqi <= 400) return '#990033';
  return '#660000';
};

const buildHtml = (lat: number, lon: number, points: Props['points'] = []) => {
  const safePts = points.map(p => ({
    lat: p.lat,
    lon: p.lon,
    aqi: p.aqi,
    city: String(p.city || '').replace(/'/g, '').slice(0, 60),
    color: aqiColor(p.aqi),
  }));

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin=""/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
<style>
  html, body, #map { margin: 0; padding: 0; height: 100%; width: 100%; background: #0F172A; }
  .leaflet-container { background: #0F172A; }
  .heat-pin {
    width: 36px; height: 36px; border-radius: 50%;
    border: 2px solid #fff;
    color: #fff; font-weight: 800;
    display: flex; align-items: center; justify-content: center;
    font-family: -apple-system, "Segoe UI", Roboto, sans-serif;
    font-size: 12px;
    box-shadow: 0 4px 10px rgba(0,0,0,0.4);
  }
  .me-pin {
    width: 22px; height: 22px; border-radius: 50%;
    background: #4F46E5; border: 3px solid #fff;
    box-shadow: 0 0 0 3px rgba(79,70,229,0.35), 0 4px 8px rgba(0,0,0,0.5);
  }
</style>
</head>
<body>
<div id="map"></div>
<script>
  const map = L.map('map', { zoomControl: true, attributionControl: false })
    .setView([${lat}, ${lon}], 11);

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap'
  }).addTo(map);

  // user marker
  L.marker([${lat}, ${lon}], {
    icon: L.divIcon({ className: '', html: '<div class="me-pin"></div>', iconSize: [22, 22], iconAnchor: [11, 11] })
  }).addTo(map);

  // city heat pins
  const pts = ${JSON.stringify(safePts)};
  pts.forEach(p => {
    L.marker([p.lat, p.lon], {
      icon: L.divIcon({
        className: '',
        html: '<div class="heat-pin" style="background:' + p.color + '">' + p.aqi + '</div>',
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      })
    }).addTo(map).bindTooltip(p.city + ' — AQI ' + p.aqi, { permanent: false, direction: 'top' });
  });
</script>
</body>
</html>`;
};

export default function MapContainer({ latitude, longitude, points = [] }: Props) {
  const html = useMemo(() => buildHtml(latitude, longitude, points), [latitude, longitude, points]);
  return (
    <View style={styles.map}>
      <WebView
        source={{ html, baseUrl: 'https://a.tile.openstreetmap.org/' }}
        style={styles.map}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        scalesPageToFit
        androidLayerType="hardware"
        setSupportMultipleWindows={false}
        mixedContentMode="always"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  map: { flex: 1, width: '100%', height: '100%' },
});
