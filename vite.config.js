import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { win7Colors } from './scripts/legacy/win7Colors.mjs';
import { DEV_SERVER_URL } from './src/shared/runtime.js';
import { COMPACT_SIDEBAR_QUERY } from './src/renderer/components/sidebarLayout.js';

const devServer = new URL(DEV_SERVER_URL);
const devSocket = new URL(devServer);
devSocket.protocol = devServer.protocol === 'https:' ? 'wss:' : 'ws:';

// CSS variables cannot be used in media conditions. Expand the same query used by matchMedia.
const sidebarMedia = {
  postcssPlugin: 'inventory-sidebar-media',
  AtRule: {
    media(rule) {
      if (rule.params.includes('(--compact-sidebar)')) {
        rule.params = rule.params.replaceAll('(--compact-sidebar)', COMPACT_SIDEBAR_QUERY);
      }
    },
  },
};

export default defineConfig(({ mode }) => ({
  root: 'src/renderer',
  base: './',
  cacheDir: '../../.cache/vite',
  plugins: [
    vue(),
    {
      name: 'development-csp',
      apply: 'serve',
      transformIndexHtml(html) {
        return html
          .replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
          .replace("connect-src 'self'", "connect-src 'self' " + devSocket.origin);
      },
    },
  ],
  server: { host: devServer.hostname, port: Number(devServer.port), strictPort: true },
  css: { postcss: { plugins: mode === 'win7' ? [sidebarMedia, win7Colors()] : [sidebarMedia] } },
  build: {
    ...(mode === 'win7' && { target: 'chrome108', cssTarget: 'chrome108' }),
    outDir: mode === 'win7' ? '../../build/legacy/renderer' : '../../build/renderer',
    emptyOutDir: true,
  },
}));
