import { defineConfig } from 'vite';
import { GAME_TITLE } from './src/gameInfo.ts';

export default defineConfig({
  plugins: [
    // index.html の %GAME_TITLE% を src/gameInfo.ts のゲーム名にする。
    { name: 'game-title', transformIndexHtml: (html) => html.replaceAll('%GAME_TITLE%', GAME_TITLE) }
  ],
  build: {
    rollupOptions: {
      // Three.js を別チャンクにして、ゲームのコードだけ変えたときに再ダウンロードしないようにする。
      output: { manualChunks: { three: ['three'] } }
    },
    // Three.js のチャンクだけで約 700KB ある。
    chunkSizeWarningLimit: 800
  }
});
