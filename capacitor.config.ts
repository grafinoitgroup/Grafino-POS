import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.grafino.pos',
  appName: 'Grafino POS',
  webDir: 'dist',
  server: {
    url: 'https://grafino-pos.pages.dev',
    androidScheme: 'https',
    cleartext: false,
  },
};

export default config;
