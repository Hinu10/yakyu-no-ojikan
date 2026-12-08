import type { CapacitorConfig } from '@capacitor/cli';
import { GAME_NAME } from './src/game.ts';

const config: CapacitorConfig = {
  appId: 'jp.hinu10.yakyunoojikan',
  appName: GAME_NAME,
  webDir: 'dist',
  ios: { contentInset: 'never', scrollEnabled: false, backgroundColor: '#102544' }
};

export default config;
