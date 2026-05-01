import React, { useEffect, useMemo } from 'react';
import { View, Dimensions, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  withDelay,
  withSequence,
  Easing,
} from 'react-native-reanimated';

/**
 * Subtle, low-cost weather background animations.
 * Picks an effect based on the Open-Meteo weather code + isDay.
 *
 * All sub-components are pointer-events:none and absolutely positioned,
 * so they never block touches on the actual UI.
 */

const { width: SW, height: SH } = Dimensions.get('window');

// ─────────────────────────  SUN  ─────────────────────────

const Sun = () => {
  const rot = useSharedValue(0);
  const pulse = useSharedValue(1);

  useEffect(() => {
    rot.value = withRepeat(
      withTiming(360, { duration: 60000, easing: Easing.linear }),
      -1,
    );
    pulse.value = withRepeat(
      withSequence(
        withTiming(1.15, { duration: 2000, easing: Easing.inOut(Easing.quad) }),
        withTiming(1, { duration: 2000, easing: Easing.inOut(Easing.quad) }),
      ),
      -1,
    );
  }, []);

  const raysStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rot.value}deg` }],
  }));
  const coreStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));

  return (
    <View pointerEvents="none" style={[styles.layer, { top: 60, right: -60 }]}>
      <Animated.View style={[styles.sunRays, raysStyle]}>
        {Array.from({ length: 12 }).map((_, i) => (
          <View
            key={i}
            style={[
              styles.ray,
              { transform: [{ rotate: `${i * 30}deg` }] },
            ]}
          />
        ))}
      </Animated.View>
      <Animated.View style={[styles.sunCore, coreStyle]} />
    </View>
  );
};

// ─────────────────────────  MOON  +  STARS  ─────────────────────────

const Moon = () => {
  const stars = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => ({
        id: i,
        x: Math.random() * SW,
        y: Math.random() * (SH * 0.45),
        size: 1 + Math.random() * 2.5,
        delay: Math.random() * 2500,
        dur: 1200 + Math.random() * 1800,
      })),
    [],
  );
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
      <View style={[styles.layer, { top: 70, right: 30 }]}>
        <View style={styles.moonCore} />
        <View style={styles.moonGlow} />
      </View>
      {stars.map(s => (
        <Star key={s.id} {...s} />
      ))}
    </View>
  );
};

const Star = ({ x, y, size, delay, dur }: any) => {
  const o = useSharedValue(0.3);
  useEffect(() => {
    o.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(1, { duration: dur }),
          withTiming(0.3, { duration: dur }),
        ),
        -1,
      ),
    );
  }, []);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: x,
          top: y,
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: '#fff',
        },
        style,
      ]}
    />
  );
};

// ─────────────────────────  RAIN  ─────────────────────────

const RainDrop = ({ x, dur, delay }: { x: number; dur: number; delay: number }) => {
  const y = useSharedValue(-30);
  useEffect(() => {
    y.value = withDelay(
      delay,
      withRepeat(
        withTiming(SH + 20, { duration: dur, easing: Easing.linear }),
        -1,
        false,
      ),
    );
  }, []);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: y.value }],
  }));
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: x,
          width: 1.5,
          height: 16,
          backgroundColor: 'rgba(180, 220, 255, 0.55)',
          borderRadius: 1,
        },
        style,
      ]}
    />
  );
};

const Rain = () => {
  const drops = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        id: i,
        x: Math.random() * SW,
        dur: 700 + Math.random() * 700,
        delay: Math.random() * 1500,
      })),
    [],
  );
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
      {drops.map(d => (
        <RainDrop key={d.id} {...d} />
      ))}
    </View>
  );
};

// ─────────────────────────  SNOW  ─────────────────────────

const SnowFlake = ({ x, dur, delay, size }: any) => {
  const y = useSharedValue(-20);
  const sway = useSharedValue(0);
  useEffect(() => {
    y.value = withDelay(
      delay,
      withRepeat(
        withTiming(SH + 20, { duration: dur, easing: Easing.linear }),
        -1,
        false,
      ),
    );
    sway.value = withRepeat(
      withSequence(
        withTiming(20, { duration: 2000 }),
        withTiming(-20, { duration: 2000 }),
      ),
      -1,
    );
  }, []);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: y.value }, { translateX: sway.value }],
  }));
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: x,
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: 'rgba(255,255,255,0.85)',
        },
        style,
      ]}
    />
  );
};

const Snow = () => {
  const flakes = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => ({
        id: i,
        x: Math.random() * SW,
        dur: 4000 + Math.random() * 3000,
        delay: Math.random() * 4000,
        size: 2 + Math.random() * 3,
      })),
    [],
  );
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
      {flakes.map(f => (
        <SnowFlake key={f.id} {...f} />
      ))}
    </View>
  );
};

// ─────────────────────────  FOG  ─────────────────────────

const FogLayer = ({ y, dur, delay, opacity, fromLeft }: any) => {
  const x = useSharedValue(fromLeft ? -SW : SW);
  useEffect(() => {
    x.value = withDelay(
      delay,
      withRepeat(
        withTiming(fromLeft ? SW : -SW, { duration: dur, easing: Easing.linear }),
        -1,
        false,
      ),
    );
  }, []);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }],
  }));
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          top: y,
          width: SW * 1.5,
          height: 80,
          backgroundColor: `rgba(255,255,255,${opacity})`,
          borderRadius: 80,
        },
        style,
      ]}
    />
  );
};

const Fog = () => (
  <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
    <FogLayer y={SH * 0.25} dur={22000} delay={0} opacity={0.08} fromLeft />
    <FogLayer y={SH * 0.4} dur={26000} delay={4000} opacity={0.07} fromLeft={false} />
    <FogLayer y={SH * 0.55} dur={20000} delay={2000} opacity={0.06} fromLeft />
  </View>
);

// ─────────────────────────  CLOUDS  ─────────────────────────

const CloudLayer = ({ y, dur, opacity, scale = 1 }: any) => {
  const x = useSharedValue(-SW * 0.3);
  useEffect(() => {
    x.value = withRepeat(
      withTiming(SW + SW * 0.3, { duration: dur, easing: Easing.linear }),
      -1,
      false,
    );
  }, []);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { scale }],
  }));
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          top: y,
          width: 180,
          height: 60,
          backgroundColor: `rgba(255,255,255,${opacity})`,
          borderRadius: 60,
        },
        style,
      ]}
    />
  );
};

const Clouds = () => (
  <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
    <CloudLayer y={SH * 0.15} dur={45000} opacity={0.18} scale={1.1} />
    <CloudLayer y={SH * 0.32} dur={60000} opacity={0.12} scale={0.85} />
  </View>
);

// ─────────────────────────  THUNDERSTORM  ─────────────────────────

const ThunderFlash = () => {
  const o = useSharedValue(0);
  useEffect(() => {
    const trigger = () => {
      o.value = withSequence(
        withTiming(0.55, { duration: 90 }),
        withTiming(0, { duration: 110 }),
        withDelay(80, withTiming(0.45, { duration: 70 })),
        withTiming(0, { duration: 200 }),
      );
    };
    // every 6-12s a flash
    const id = setInterval(() => trigger(), 6000 + Math.random() * 6000);
    return () => clearInterval(id);
  }, []);
  const style = useAnimatedStyle(() => ({
    opacity: o.value,
  }));
  return (
    <>
      <Rain />
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFillObject, { backgroundColor: '#fff' }, style]}
      />
    </>
  );
};

// ─────────────────────────  ROUTER  ─────────────────────────

type Props = { code: number; isDay: boolean };

export default function WeatherAnimation({ code, isDay }: Props) {
  // Clear / mainly-clear
  if (code === 0 || code === 1) return isDay ? <Sun /> : <Moon />;

  // Partly cloudy / overcast
  if (code === 2 || code === 3) {
    return (
      <>
        {!isDay && <Moon />}
        <Clouds />
      </>
    );
  }

  // Fog
  if (code === 45 || code === 48) return <Fog />;

  // Drizzle / rain
  if ((code >= 51 && code <= 65) || (code >= 80 && code <= 82)) return <Rain />;

  // Snow
  if (code === 71 || code === 73 || code === 75) return <Snow />;

  // Thunderstorm
  if (code === 95 || code === 96 || code === 99) return <ThunderFlash />;

  // Default: subtle clouds during day, moon+stars at night
  return isDay ? <Clouds /> : <Moon />;
}

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
  },
  sunRays: {
    width: 240,
    height: 240,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ray: {
    position: 'absolute',
    width: 3,
    height: 240,
    backgroundColor: 'rgba(255, 215, 100, 0.15)',
    borderRadius: 2,
  },
  sunCore: {
    position: 'absolute',
    top: 90,
    left: 90,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(255, 224, 130, 0.55)',
    shadowColor: '#FFD86B',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 36,
    elevation: 18,
  },
  moonCore: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(245, 245, 235, 0.85)',
    shadowColor: '#fff',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 25,
    elevation: 10,
  },
  moonGlow: {
    position: 'absolute',
    top: -15,
    left: -15,
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(200, 220, 255, 0.08)',
  },
});
