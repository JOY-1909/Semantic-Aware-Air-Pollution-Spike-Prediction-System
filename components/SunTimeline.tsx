import React from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

type Props = {
  sunrise?: string; // "HH:MM" or "HH:MM:SS"
  sunset?: string;
  isDay?: boolean;
};

function parseHM(s?: string): number | null {
  if (!s) return null;
  const [h, m] = s.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

/**
 * Visual sun-position timeline. Shows current position between sunrise and
 * sunset, with day length, time-until-next-event, and daylight progress %.
 */
export default function SunTimeline({ sunrise, sunset, isDay = true }: Props) {
  const sunriseMin = parseHM(sunrise) ?? 360;  // default 06:00
  const sunsetMin = parseHM(sunset) ?? 1140;   // default 19:00

  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();

  // Daylight portion of the day
  const dayLength = sunsetMin - sunriseMin;
  let progress: number;
  let inDaylight: boolean;
  let nextEventLabel: string;
  let nextEventTime: string;
  let nextEventMinutes: number;

  if (nowMin < sunriseMin) {
    // Before sunrise — show the night progress (previous sunset → upcoming sunrise)
    progress = 0;
    inDaylight = false;
    nextEventLabel = 'Sunrise in';
    nextEventMinutes = sunriseMin - nowMin;
    nextEventTime = sunrise || '06:00';
  } else if (nowMin >= sunsetMin) {
    progress = 1;
    inDaylight = false;
    nextEventLabel = 'Sunrise in';
    nextEventMinutes = (24 * 60) - nowMin + sunriseMin;
    nextEventTime = sunrise || '06:00';
  } else {
    progress = (nowMin - sunriseMin) / dayLength;
    inDaylight = true;
    nextEventLabel = 'Sunset in';
    nextEventMinutes = sunsetMin - nowMin;
    nextEventTime = sunset || '19:00';
  }

  const progressPct = Math.max(0, Math.min(100, progress * 100));
  const hours = Math.floor(nextEventMinutes / 60);
  const mins = nextEventMinutes % 60;
  const remainText = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;

  const dayLengthHours = Math.floor(dayLength / 60);
  const dayLengthMins = dayLength % 60;

  return (
    <View className="mt-6 mx-6 bg-white/10 backdrop-blur-xl rounded-3xl p-5 border border-white/20">
      <View className="flex-row items-center justify-between mb-4">
        <View className="flex-row items-center">
          <Ionicons name={inDaylight ? 'sunny' : 'moon'} size={20} color={inDaylight ? '#FCD34D' : '#A78BFA'} />
          <Text className="text-white font-bold text-lg ml-2">Sun Timeline</Text>
        </View>
        <Text className="text-white/50 text-xs">{dayLengthHours}h {dayLengthMins}m daylight</Text>
      </View>

      {/* Sunrise / Sunset endpoints */}
      <View className="flex-row justify-between mb-2">
        <View className="items-start">
          <View className="flex-row items-center">
            <Ionicons name="arrow-up-outline" size={12} color="#FCD34D" />
            <Text className="text-white/60 text-[10px] ml-1 uppercase tracking-wider font-bold">Sunrise</Text>
          </View>
          <Text className="text-white font-bold text-sm mt-1">{sunrise?.slice(0, 5) ?? '--:--'}</Text>
        </View>
        <View className="items-end">
          <View className="flex-row items-center">
            <Text className="text-white/60 text-[10px] mr-1 uppercase tracking-wider font-bold">Sunset</Text>
            <Ionicons name="arrow-down-outline" size={12} color="#FB923C" />
          </View>
          <Text className="text-white font-bold text-sm mt-1">{sunset?.slice(0, 5) ?? '--:--'}</Text>
        </View>
      </View>

      {/* Arc/track + progress */}
      <View style={{ height: 22, justifyContent: 'center', marginVertical: 8 }}>
        <View style={{
          height: 4,
          backgroundColor: 'rgba(255,255,255,0.15)',
          borderRadius: 2,
          overflow: 'hidden',
        }}>
          <LinearGradient
            colors={['#FCD34D', '#FB923C', '#A78BFA']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={{
              width: `${progressPct}%`,
              height: 4,
              borderRadius: 2,
            }}
          />
        </View>

        {/* Sun/moon marker positioned along the track */}
        <View style={{
          position: 'absolute',
          left: `${progressPct}%`,
          marginLeft: -11,
          width: 22,
          height: 22,
          borderRadius: 11,
          backgroundColor: inDaylight ? '#FCD34D' : '#A78BFA',
          alignItems: 'center',
          justifyContent: 'center',
          shadowColor: inDaylight ? '#FCD34D' : '#A78BFA',
          shadowOffset: { width: 0, height: 0 },
          shadowOpacity: 0.8,
          shadowRadius: 8,
          elevation: 6,
        }}>
          <Ionicons name={inDaylight ? 'sunny' : 'moon'} size={12} color="#fff" />
        </View>
      </View>

      {/* Next event countdown */}
      <View className="flex-row items-center justify-center mt-2">
        <Ionicons name="time-outline" size={12} color="rgba(255,255,255,0.5)" />
        <Text className="text-white/60 text-xs ml-1">
          {nextEventLabel} <Text className="text-white font-bold">{remainText}</Text> · {nextEventTime.slice(0, 5)}
        </Text>
      </View>
    </View>
  );
}
