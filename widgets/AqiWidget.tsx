"use no memo";
/**
 * Android home-screen widget — built with react-native-android-widget.
 *
 * Visual design intentionally matches the user's reference (system OEM
 * weather widget): transparent background, white text on wallpaper, small
 * date + weather + AQI lines on top, huge stacked HH / MM time below.
 *
 * Note: "use no memo" disables React Compiler for this file — the widget
 * library walks the raw JSX tree via React internals and the compiler's
 * memoisation transforms break that walk.
 */

import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';

export type AqiWidgetData = {
  day: string;
  date: string;
  time: string;
  temp: number | null;
  condition: string;
  aqi: number | null;
  category: string;
  city: string;
  color: string;
};

const FALLBACK: AqiWidgetData = {
  day: '—', date: '—', time: '--:--',
  temp: null, condition: 'Open the app', aqi: null,
  category: '—', city: '—', color: '#FFFFFF',
};

const FONT_LIGHT = 'sans-serif-light';
const FONT_REGULAR = 'sans-serif';
const TRANSPARENT = '#00000000'; // fully-transparent hex (some Android widget renderers don't accept the "transparent" keyword)

export function AqiWidget({ data = FALLBACK }: { data?: AqiWidgetData }) {
  const [hh = '--', mm = '--'] = (data.time || '--:--').split(':');

  const tempPart = data.temp != null ? `${Math.round(data.temp)}°` : '';
  const weatherLine = [data.condition, tempPart].filter(Boolean).join('  ·  ');
  const aqiLine = data.aqi != null ? `AQI ${data.aqi}  ·  ${data.category}` : '';

  return (
    <FlexWidget
      style={{
        height: 'match_parent',
        width: 'match_parent',
        flexDirection: 'column',
        backgroundColor: TRANSPARENT,
        padding: 14,
        justifyContent: 'flex-start',
      }}
      clickAction="OPEN_APP"
    >
      {/* Day + Date — larger, more present */}
      <TextWidget
        text={`${data.day}, ${data.date}`}
        style={{
          color: '#FFFFFF',
          fontSize: 22,
          fontWeight: '600',
          fontFamily: FONT_REGULAR,
        }}
      />

      {/* Weather: condition + temp */}
      {weatherLine ? (
        <TextWidget
          text={weatherLine}
          style={{
            color: '#FFFFFF',
            fontSize: 15,
            fontWeight: '400',
            fontFamily: FONT_REGULAR,
            marginTop: 2,
          }}
        />
      ) : null}

      {/* AQI on its own line — larger and bolder for emphasis */}
      {aqiLine ? (
        <TextWidget
          text={aqiLine}
          style={{
            color: '#FFFFFF',
            fontSize: 18,
            fontWeight: '700',
            fontFamily: FONT_REGULAR,
            marginTop: 4,
          }}
        />
      ) : null}

      {/* Huge horizontal time — HH:MM on a single line, bold */}
      <TextWidget
        text={`${hh}:${mm}`}
        style={{
          color: '#FFFFFF',
          fontSize: 64,
          fontWeight: '700',
          fontFamily: FONT_REGULAR,
          marginTop: 8,
        }}
      />
    </FlexWidget>
  );
}
