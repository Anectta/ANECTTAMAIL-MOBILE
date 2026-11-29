import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'br.com.allomail',
  appName: 'alloM@il',
  webDir: 'dist',
  backgroundColor: '#060a12',
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#060a12',
    },
    Keyboard: {
      resize: 'body',
      style: 'DARK',
    },
  },
};

export default config;
