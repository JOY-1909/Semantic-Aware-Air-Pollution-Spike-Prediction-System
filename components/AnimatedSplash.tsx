/**
 * Animated splash screen — covers the JS bootstrap with a tasteful 2-3s
 * sequence: pulsing logo ring + floating air particles + brand reveal,
 * then fades out into the home screen.
 *
 * Mounts at the top of app/_layout.tsx so it's the very first JS thing
 * the user sees after the dev-client / native splash hands off.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Image, Dimensions, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  withSequence,
  withDelay,
  withSpring,
  Easing,
  runOnJS,
} from 'react-native-reanimated';

const { width: SW, height: SH } = Dimensions.get('window');
const SPLASH_DURATION_MS = 2600;

/** Floating particle (suggests air / dust drifting) */
const Particle = ({ x, dur, delay, size }: any) => {
  const y = useSharedValue(SH + 30);
  const o = useSharedValue(0);
  useEffect(() => {
    o.value = withDelay(delay, withTiming(0.8, { duration: 400 }));
    y.value = withDelay(
      delay,
      withRepeat(
        withTiming(-50, { duration: dur, easing: Easing.linear }),
        -1,
        false,
      ),
    );
  }, []);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: y.value }],
    opacity: o.value,
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          left: x,
          top: SH,
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: '#A78BFA',
          shadowColor: '#A78BFA',
          shadowOffset: { width: 0, height: 0 },
          shadowOpacity: 0.6,
          shadowRadius: 6,
        },
        style,
      ]}
    />
  );
};

const PulseRing = ({ delay = 0 }: { delay?: number }) => {
  const scale = useSharedValue(0.7);
  const opacity = useSharedValue(0.6);
  useEffect(() => {
    scale.value = withDelay(
      delay,
      withRepeat(withTiming(1.6, { duration: 1800, easing: Easing.out(Easing.quad) }), -1, false),
    );
    opacity.value = withDelay(
      delay,
      withRepeat(withTiming(0, { duration: 1800, easing: Easing.linear }), -1, false),
    );
  }, []);
  const style = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          width: 180,
          height: 180,
          borderRadius: 90,
          borderWidth: 2,
          borderColor: '#A78BFA',
        },
        style,
      ]}
    />
  );
};

type Props = {
  onDone?: () => void;
};

export default function AnimatedSplash({ onDone }: Props) {
  const [visible, setVisible] = useState(true);
  const fade = useSharedValue(1);
  const logoScale = useSharedValue(0.6);
  const logoOpacity = useSharedValue(0);
  const titleY = useSharedValue(20);
  const titleO = useSharedValue(0);
  const subO = useSharedValue(0);

  // Stable random particle positions
  const particles = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => ({
        id: i,
        x: Math.random() * SW,
        dur: 3500 + Math.random() * 2500,
        delay: Math.random() * 1500,
        size: 2 + Math.random() * 4,
      })),
    [],
  );

  useEffect(() => {
    // logo: pop in
    logoScale.value = withSpring(1, { damping: 12, stiffness: 110 });
    logoOpacity.value = withTiming(1, { duration: 500 });

    // title + subtitle: slide up + fade in
    titleY.value = withDelay(300, withSpring(0, { damping: 18, stiffness: 130 }));
    titleO.value = withDelay(300, withTiming(1, { duration: 500 }));
    subO.value = withDelay(700, withTiming(1, { duration: 500 }));

    // fade out + dismiss
    const t = setTimeout(() => {
      fade.value = withTiming(0, { duration: 450 }, (finished) => {
        if (finished) runOnJS(setVisible)(false);
      });
    }, SPLASH_DURATION_MS);

    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!visible && onDone) onDone();
  }, [visible]);

  const containerStyle = useAnimatedStyle(() => ({
    opacity: fade.value,
  }));
  const logoStyle = useAnimatedStyle(() => ({
    transform: [{ scale: logoScale.value }],
    opacity: logoOpacity.value,
  }));
  const titleStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: titleY.value }],
    opacity: titleO.value,
  }));
  const subStyle = useAnimatedStyle(() => ({ opacity: subO.value }));

  if (!visible) return null;

  return (
    <Animated.View
      style={[StyleSheet.absoluteFillObject, { zIndex: 9999, elevation: 9999 }, containerStyle]}
      pointerEvents="auto"
    >
      <LinearGradient
        colors={['#1E1B4B', '#0F172A', '#020617']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />

      {/* Floating dust / air particles */}
      {particles.map(p => (
        <Particle key={p.id} {...p} />
      ))}

      {/* Centred content */}
      <View style={styles.center}>
        {/* Pulsing rings */}
        <PulseRing delay={0} />
        <PulseRing delay={600} />
        <PulseRing delay={1200} />

        {/* Logo bubble */}
        <Animated.View style={[styles.logoBubble, logoStyle]}>
          <View style={styles.logoInner}>
            <Image
              source={require('../assets/images/icon.png')}
              style={{ width: 64, height: 64, borderRadius: 16 }}
              resizeMode="contain"
            />
          </View>
        </Animated.View>

        {/* Title */}
        <Animated.View style={[styles.titleWrap, titleStyle]}>
          <Text style={styles.title}>Air Quality ML</Text>
        </Animated.View>

        {/* Subtitle pills */}
        <Animated.View style={[styles.subRow, subStyle]}>
          <View style={styles.pill}>
            <Ionicons name="shield-checkmark" size={11} color="#86EFAC" />
            <Text style={styles.pillText}>CPCB</Text>
          </View>
          <View style={styles.pill}>
            <Ionicons name="pulse" size={11} color="#FCD34D" />
            <Text style={styles.pillText}>Live</Text>
          </View>
          <View style={styles.pill}>
            <Ionicons name="sparkles" size={11} color="#A78BFA" />
            <Text style={styles.pillText}>Local AI</Text>
          </View>
        </Animated.View>

        {/* Loading dots */}
        <View style={{ marginTop: 28 }}>
          <LoadingDots />
        </View>
      </View>
    </Animated.View>
  );
}

/** Three pulsing dots for "loading…" */
const LoadingDots = () => {
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <Dot delay={0} />
      <Dot delay={150} />
      <Dot delay={300} />
    </View>
  );
};

const Dot = ({ delay }: { delay: number }) => {
  const o = useSharedValue(0.3);
  const s = useSharedValue(0.7);
  useEffect(() => {
    o.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 400 }),
          withTiming(0.3, { duration: 400 }),
        ),
        -1,
      ),
    );
    s.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 400 }),
          withTiming(0.7, { duration: 400 }),
        ),
        -1,
      ),
    );
  }, []);
  const style = useAnimatedStyle(() => ({
    opacity: o.value,
    transform: [{ scale: s.value }],
  }));
  return (
    <Animated.View
      style={[
        {
          width: 8,
          height: 8,
          borderRadius: 4,
          backgroundColor: '#A78BFA',
        },
        style,
      ]}
    />
  );
};

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoBubble: {
    width: 110,
    height: 110,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(167,139,250,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(167,139,250,0.45)',
    shadowColor: '#A78BFA',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.6,
    shadowRadius: 24,
    elevation: 12,
  },
  logoInner: {
    width: 92,
    height: 92,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  titleWrap: {
    marginTop: 26,
  },
  title: {
    color: '#fff',
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  subRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  pillText: {
    color: '#E2E8F0',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
