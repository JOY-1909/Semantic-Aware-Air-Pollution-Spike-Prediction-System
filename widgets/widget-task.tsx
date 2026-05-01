"use no memo";
/**
 * Widget task handler — invoked by Android when the widget needs a refresh:
 *   - WIDGET_ADDED: user dropped the widget onto home screen
 *   - WIDGET_UPDATE: periodic update (every 30 min by app.json config)
 *   - WIDGET_RESIZED: user resized the widget
 *   - WIDGET_DELETED: removed
 *   - WIDGET_CLICK: tap action (we use OPEN_APP, no custom handler needed)
 *
 * Reads the latest snapshot from AsyncStorage (written by the app whenever
 * fresh CPCB AQI data arrives), then renders the AqiWidget with that data.
 */

import React from 'react';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AqiWidget, type AqiWidgetData } from './AqiWidget';

const STORAGE_KEY = 'widget_snapshot';

const nameToWidget = {
  Aqi: AqiWidget,
};

function nowDayDateTime() {
  const d = new Date();
  const day = d.toLocaleDateString(undefined, { weekday: 'short' });
  const date = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
  return { day, date, time };
}

async function loadSnapshot(): Promise<AqiWidgetData> {
  const fresh = nowDayDateTime();
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const stored = raw ? JSON.parse(raw) : null;
    return {
      day: fresh.day,
      date: fresh.date,
      time: fresh.time,
      city: stored?.city ?? 'Open the app',
      temp: stored?.temp ?? null,
      condition: stored?.condition ?? 'No data',
      aqi: stored?.aqi ?? null,
      category: stored?.category ?? '—',
      color: stored?.color ?? '#A78BFA',
    };
  } catch {
    return {
      day: fresh.day,
      date: fresh.date,
      time: fresh.time,
      city: 'Open the app',
      temp: null,
      condition: 'No data',
      aqi: null,
      category: '—',
      color: '#A78BFA',
    };
  }
}

export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  const widgetInfo = props.widgetInfo;
  const Widget = nameToWidget[widgetInfo.widgetName as keyof typeof nameToWidget];
  if (!Widget) return;

  const data = await loadSnapshot();

  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_RESIZED':
    case 'WIDGET_UPDATE':
      props.renderWidget(<Widget data={data} />);
      break;
    case 'WIDGET_DELETED':
      // nothing to clean up
      break;
    default:
      break;
  }
}
