/**
 * Custom app entry. Registers the Android home-screen widget task handler
 * BEFORE Expo Router bootstraps, so the handler is available in headless
 * widget-update contexts (where the JS runs without the app's UI).
 */

import {
  registerWidgetTaskHandler,
  registerWidgetConfigurationScreen,
} from 'react-native-android-widget';
import { widgetTaskHandler } from './widgets/widget-task';
import AutoConfirmConfig from './widgets/config-screen';

registerWidgetTaskHandler(widgetTaskHandler);

// Android launches this screen when the user adds the widget to home screen
// (because we set `widgetFeatures: "reconfigurable"` in app.json). It auto-
// confirms via setResult('ok') so the user never sees a real config UI —
// they just drop the widget and it appears.
registerWidgetConfigurationScreen(AutoConfirmConfig);

// Hand off to Expo Router for the rest of the app
import 'expo-router/entry';
