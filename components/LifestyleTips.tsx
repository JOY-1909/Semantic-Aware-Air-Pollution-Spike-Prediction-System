import React from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

type Tip = {
  icon: string;
  label: string;
  status: 'good' | 'okay' | 'avoid';
  detail?: string;
};

type Props = {
  aqi: number | null;
  pm25?: number | null;
  pm10?: number | null;
  uv?: number;
  humidity?: number;
  windSpeed?: number;
};

/**
 * Pollution-first lifestyle suggestions, computed from current AQI + secondary
 * weather signals. Each card carries a "status" so the UI can colour-code
 * good/okay/avoid uniformly.
 */
function buildTips({ aqi, uv = 0, humidity = 50, windSpeed = 0 }: Props): Tip[] {
  const safeAqi = aqi ?? 0;
  const isGood = safeAqi <= 100;
  const isModerate = safeAqi > 100 && safeAqi <= 200;
  const isPoor = safeAqi > 200;

  const tips: Tip[] = [
    {
      icon: 'fitness',
      label: 'Outdoor workout',
      status: isPoor ? 'avoid' : isModerate ? 'okay' : 'good',
      detail: isPoor ? 'Move indoors' : isModerate ? 'Light exercise' : 'Safe to run',
    },
    {
      icon: 'shield-checkmark',
      label: 'N95 mask',
      status: safeAqi > 200 ? 'avoid' : safeAqi > 100 ? 'okay' : 'good',
      detail: safeAqi > 200 ? 'Required outside' : safeAqi > 100 ? 'Recommended' : 'Not needed',
    },
    {
      icon: 'home',
      label: 'Open windows',
      status: isPoor ? 'avoid' : isModerate ? 'okay' : 'good',
      detail: isPoor ? 'Keep closed' : isModerate ? 'Brief only' : 'Ventilate freely',
    },
    {
      icon: 'walk',
      label: 'Outdoor walk',
      status: safeAqi > 250 ? 'avoid' : safeAqi > 150 ? 'okay' : 'good',
      detail: safeAqi > 250 ? 'Stay indoors' : safeAqi > 150 ? 'Limit duration' : 'Enjoy a walk',
    },
    {
      icon: 'people',
      label: 'Kids outside',
      status: safeAqi > 80 ? (safeAqi > 200 ? 'avoid' : 'okay') : 'good',
      detail: safeAqi > 200 ? 'Keep indoors' : safeAqi > 80 ? 'Reduce outdoor time' : 'Safe to play',
    },
    {
      icon: 'bicycle',
      label: 'Cycling',
      status: isPoor ? 'avoid' : isModerate ? 'okay' : 'good',
      detail: isPoor ? 'Skip today' : isModerate ? 'Short rides only' : 'Good conditions',
    },
    {
      icon: 'leaf',
      label: 'Air purifier',
      status: safeAqi > 100 ? 'avoid' : 'good',
      detail: safeAqi > 100 ? 'Run on high' : 'Standby OK',
    },
    {
      icon: 'sunny',
      label: 'UV exposure',
      status: uv > 7 ? 'avoid' : uv > 4 ? 'okay' : 'good',
      detail: uv > 7 ? 'Cover up' : uv > 4 ? 'Use sunscreen' : `UV ${Math.round(uv)} — low`,
    },
    {
      icon: 'water',
      label: 'Hydration',
      status: humidity < 30 ? 'okay' : 'good',
      detail: humidity < 30 ? 'Air is dry' : `Humidity ${Math.round(humidity)}%`,
    },
  ];

  return tips;
}

const colours: Record<Tip['status'], { fg: string; bg: string; border: string }> = {
  good:  { fg: '#4ADE80', bg: 'rgba(74,222,128,0.12)',  border: 'rgba(74,222,128,0.35)' },
  okay:  { fg: '#FACC15', bg: 'rgba(250,204,21,0.12)',  border: 'rgba(250,204,21,0.35)' },
  avoid: { fg: '#F87171', bg: 'rgba(248,113,113,0.12)', border: 'rgba(248,113,113,0.35)' },
};

const statusLabel: Record<Tip['status'], string> = {
  good: 'Good',
  okay: 'Caution',
  avoid: 'Avoid',
};

export default function LifestyleTips(props: Props) {
  const tips = buildTips(props);

  return (
    <View className="mt-6 mx-6 bg-white/10 backdrop-blur-xl rounded-3xl p-5 border border-white/20">
      <View className="flex-row items-center mb-4">
        <Ionicons name="heart" size={20} color="#A78BFA" />
        <Text className="text-white font-bold text-lg ml-2">Lifestyle Tips</Text>
        <Text className="text-white/40 text-xs ml-2">(based on current AQI)</Text>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
        {tips.map((tip, idx) => {
          const c = colours[tip.status];
          return (
            <View
              key={idx}
              style={{
                width: '33.33%',
                paddingHorizontal: 4,
                marginBottom: 8,
              }}
            >
              <View
                style={{
                  backgroundColor: c.bg,
                  borderColor: c.border,
                  borderWidth: 1,
                  borderRadius: 14,
                  padding: 10,
                  alignItems: 'center',
                  minHeight: 98,
                  justifyContent: 'center',
                }}
              >
                <Ionicons name={tip.icon as any} size={20} color={c.fg} />
                <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700', marginTop: 6, textAlign: 'center' }} numberOfLines={1}>
                  {tip.label}
                </Text>
                <Text style={{ color: c.fg, fontSize: 9, fontWeight: '700', marginTop: 2, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  {statusLabel[tip.status]}
                </Text>
                {tip.detail && (
                  <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 9, marginTop: 2, textAlign: 'center' }} numberOfLines={1}>
                    {tip.detail}
                  </Text>
                )}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}
