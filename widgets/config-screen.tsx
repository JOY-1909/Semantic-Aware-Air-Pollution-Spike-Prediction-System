"use no memo";
/**
 * Auto-confirming widget configuration screen.
 *
 * Android launches this when the user adds the widget (because we declared
 * `widgetFeatures: "reconfigurable"` in app.json). We don't actually want a
 * config UI — the widget just shows whatever AQI the app cached — so we
 * render the widget once with a fallback snapshot and immediately call
 * setResult('ok'), which closes the activity and adds the widget.
 */

import React, { useEffect } from 'react';
import type { WidgetConfigurationScreen } from 'react-native-android-widget';
import { AqiWidget, type AqiWidgetData } from './AqiWidget';

const FALLBACK: AqiWidgetData = {
  day: '—', date: '—', time: '--:--',
  city: 'Open the app',
  temp: null,
  condition: 'No data',
  aqi: null,
  category: '—',
  color: '#A78BFA',
};

const AutoConfirmConfig: WidgetConfigurationScreen = ({ renderWidget, setResult }) => {
  useEffect(() => {
    // Draw a fallback preview, then immediately confirm. The activity exits
    // and Android shows the real widget on the home screen — which the task
    // handler will populate with cached data on the next update tick.
    try {
      renderWidget(<AqiWidget data={FALLBACK} />);
    } catch {}
    setResult('ok');
  }, []);

  return null as any;
};

export default AutoConfirmConfig;
