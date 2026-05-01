import React, { useEffect } from 'react';
import { View, Text, ScrollView, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  withSequence,
  withDelay,
  withSpring,
  Easing,
} from 'react-native-reanimated';

type AlertItem = {
  level: 'warning' | 'alert' | 'emergency';
  title: string;
  city: string;
  aqi: number;
  category: string;
  color: string;
  dominant_pollutant: string;
  message: string;
};

type Props = {
  alerts: AlertItem[];
};

/**
 * Animated notification-style banner for active CPCB alerts.
 * - Slides down on mount
 * - Live pulsing red dot
 * - Per-city pills also slide in with staggered delay
 */
export default function NotificationBanner({ alerts }: Props) {
  const translateY = useSharedValue(-30);
  const opacity = useSharedValue(0);
  const dot = useSharedValue(0.6);

  useEffect(() => {
    if (alerts.length === 0) {
      translateY.value = withTiming(-30, { duration: 300 });
      opacity.value = withTiming(0, { duration: 300 });
      return;
    }

    translateY.value = withSpring(0, { damping: 16, stiffness: 110 });
    opacity.value = withTiming(1, { duration: 600, easing: Easing.out(Easing.cubic) });

    dot.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 700, easing: Easing.inOut(Easing.quad) }),
        withTiming(0.4, { duration: 700, easing: Easing.inOut(Easing.quad) }),
      ),
      -1,
    );
  }, [alerts.length]);

  const containerStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
    opacity: opacity.value,
  }));

  const dotStyle = useAnimatedStyle(() => ({
    opacity: dot.value,
    transform: [{ scale: 0.8 + dot.value * 0.4 }],
  }));

  if (alerts.length === 0) return null;

  return (
    <Animated.View style={[{ width: '100%', marginBottom: 16 }, containerStyle]}>
      <View style={{
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 8,
        paddingHorizontal: 4,
      }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Animated.View
            style={[{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: '#FF3B30',
              marginRight: 6,
              shadowColor: '#FF3B30',
              shadowOffset: { width: 0, height: 0 },
              shadowOpacity: 1,
              shadowRadius: 6,
              elevation: 6,
            }, dotStyle]}
          />
          <Ionicons name="notifications" size={13} color="#FCA5A5" />
        </View>
        <Text style={{
          color: '#fff',
          fontSize: 11,
          fontWeight: '800',
          marginLeft: 6,
          textTransform: 'uppercase',
          letterSpacing: 0.6,
        }}>
          Live Alerts · {alerts.length} {alerts.length === 1 ? 'city' : 'cities'} affected
        </Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 4, paddingRight: 8 }}
      >
        {alerts.map((a, idx) => (
          <AnimatedPill key={`${a.city}-${idx}`} alert={a} index={idx} />
        ))}
      </ScrollView>
    </Animated.View>
  );
}

const AnimatedPill = ({ alert: a, index }: { alert: AlertItem; index: number }) => {
  const x = useSharedValue(40);
  const opacity = useSharedValue(0);

  useEffect(() => {
    const delay = 80 + index * 90;
    x.value = withDelay(delay, withSpring(0, { damping: 18, stiffness: 130 }));
    opacity.value = withDelay(delay, withTiming(1, { duration: 400 }));
  }, []);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }],
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      style={[
        {
          marginRight: 8,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: 16,
          backgroundColor: a.color + '22',
          borderWidth: 1,
          borderColor: a.color + '70',
        },
        style,
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{
          width: 6,
          height: 6,
          borderRadius: 3,
          backgroundColor: a.color,
          marginRight: 6,
        }} />
        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800', marginRight: 6 }}>
          {a.city}
        </Text>
        <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '600' }}>
          AQI {a.aqi}
        </Text>
      </View>
      <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 10, marginTop: 2 }}>
        {a.category} · {a.dominant_pollutant}
      </Text>
    </Animated.View>
  );
};
