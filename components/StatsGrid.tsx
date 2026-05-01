import React from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

type Props = {
  uvIndex?: number;
  feelsLike?: number;
  humidity?: number;
  windSpeed?: number;
  pressure?: number;
  visibility?: number;
};

const uvLabel = (uv: number) => {
  if (uv <= 2) return { label: 'Low', color: '#4ADE80' };
  if (uv <= 5) return { label: 'Moderate', color: '#FACC15' };
  if (uv <= 7) return { label: 'High', color: '#FB923C' };
  if (uv <= 10) return { label: 'Very High', color: '#F87171' };
  return { label: 'Extreme', color: '#C084FC' };
};

const StatCard = ({ icon, color, label, value, unit, sub }: any) => (
  <View
    style={{
      width: '33.33%',
      paddingHorizontal: 4,
      marginBottom: 8,
    }}
  >
    <View
      style={{
        backgroundColor: 'rgba(255,255,255,0.06)',
        borderColor: 'rgba(255,255,255,0.12)',
        borderWidth: 1,
        borderRadius: 16,
        padding: 12,
        minHeight: 110,
      }}
    >
      <Ionicons name={icon} size={18} color={color} />
      <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 11, marginTop: 6, fontWeight: '600' }}>
        {label}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', marginTop: 4 }}>
        <Text style={{ color: '#fff', fontSize: 22, fontWeight: '900' }}>{value}</Text>
        {unit && <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11, marginLeft: 2 }}>{unit}</Text>}
      </View>
      {sub && (
        <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 10, marginTop: 2 }} numberOfLines={1}>
          {sub}
        </Text>
      )}
    </View>
  </View>
);

export default function StatsGrid({
  uvIndex = 0,
  feelsLike,
  humidity,
  windSpeed,
  pressure,
  visibility,
}: Props) {
  const uv = uvLabel(uvIndex);
  return (
    <View className="mt-6 mx-6 bg-white/10 backdrop-blur-xl rounded-3xl p-5 border border-white/20">
      <View className="flex-row items-center mb-4">
        <Ionicons name="speedometer" size={20} color="#60A5FA" />
        <Text className="text-white font-bold text-lg ml-2">Conditions</Text>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
        <StatCard
          icon="sunny-outline"
          color={uv.color}
          label="UV index"
          value={Math.round(uvIndex)}
          sub={uv.label}
        />
        <StatCard
          icon="thermometer-outline"
          color="#FB923C"
          label="Feels like"
          value={feelsLike != null ? Math.round(feelsLike) : '--'}
          unit="°"
        />
        <StatCard
          icon="water-outline"
          color="#60A5FA"
          label="Humidity"
          value={humidity != null ? Math.round(humidity) : '--'}
          unit="%"
        />
        <StatCard
          icon="navigate-outline"
          color="#A78BFA"
          label="Wind"
          value={windSpeed != null ? Math.round(windSpeed) : '--'}
          unit="km/h"
        />
        <StatCard
          icon="speedometer-outline"
          color="#34D399"
          label="Pressure"
          value={pressure != null ? Math.round(pressure) : '--'}
          unit="hPa"
        />
        <StatCard
          icon="eye-outline"
          color="#22D3EE"
          label="Visibility"
          value={visibility != null ? visibility.toFixed(1) : '--'}
          unit="km"
        />
      </View>
    </View>
  );
}
