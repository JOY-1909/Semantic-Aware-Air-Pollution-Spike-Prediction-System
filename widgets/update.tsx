"use no memo";
/**
 * Helpers the app calls to push a fresh widget snapshot.
 * The snapshot lives in AsyncStorage; the widget task handler reads it.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { requestWidgetUpdate } from 'react-native-android-widget';
import { Platform } from 'react-native';
import { AqiWidget, type AqiWidgetData } from './AqiWidget';

const STORAGE_KEY = 'widget_snapshot';

type Snapshot = {
  city: string;
  temp: number | null;
  condition: string;
  aqi: number | null;
  category: string;
  color: string;
};

function nowDayDateTime() {
  const d = new Date();
  return {
    day:  d.toLocaleDateString(undefined, { weekday: 'short' }),
    date: d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
    time: d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false }),
  };
}

export async function pushWidgetSnapshot(snap: Snapshot): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
    const t = nowDayDateTime();
    const data: AqiWidgetData = { ...t, ...snap };
    await requestWidgetUpdate({
      widgetName: 'Aqi',
      renderWidget: () => <AqiWidget data={data} />,
    });
  } catch {
    // best-effort; widget will retry on next periodic update
  }
}
