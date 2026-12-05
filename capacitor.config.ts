import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.grafino.pos',
  appName: 'Grafino POS',
  webDir: 'dist',
  server: {
    url: 'https://grafinopos.netlify.app',
    androidScheme: 'https',
    cleartext: false,
  },
};

export default config;
