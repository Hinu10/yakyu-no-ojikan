import { GAME_NAME } from './src/game.ts';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [{ name: 'game-title', transformIndexHtml: (html) => html.replace('%GAME_NAME%', GAME_NAME) }],
  build: {
    rollupOptions: {
      // Three.js を別チャンクにして、ゲームのコードだけ変えたときに再ダウンロードしないようにする。
      output: { manualChunks: { three: ['three'] } }
    },
    // Three.js のチャンクだけで約 700KB ある。
    chunkSizeWarningLimit: 800
  }
});
