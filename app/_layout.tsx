import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';
import "../global.css";
import AnimatedSplash from '../components/AnimatedSplash';

export default function RootLayout() {
  const [splashDone, setSplashDone] = useState(false);

  return (
    <View style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="settings" options={{ presentation: 'card' }} />
      </Stack>
      <StatusBar style="light" />

      {/* Animated splash overlays everything until it self-dismisses (~2.6s) */}
      {!splashDone && <AnimatedSplash onDone={() => setSplashDone(true)} />}
    </View>
  );
}
