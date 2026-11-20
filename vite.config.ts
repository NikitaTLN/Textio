import { defineConfig } from 'vite';

export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  build: {
    // The system webviews Tauri runs on: WebView2, WebKitGTK, and WKWebView.
    target: ['chrome105', 'safari15'],
    modulePreload: { polyfill: false },
  },
});
