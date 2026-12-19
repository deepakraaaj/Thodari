import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.grouptrace.app',
  appName: 'GroupTrace',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SpeechRecognition: {
      // Language defaults to device locale
    },
    TextToSpeech: {
      // Uses device TTS engine
    },
  },
  android: {
    // Required by background-geolocation: otherwise Android stops location
    // updates after ~5 minutes in the background.
    useLegacyBridge: true,
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    contentInset: 'automatic',
  },
};

export default config;
