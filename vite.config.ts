/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      // 아이콘·스플래시 화면을 pwa-assets.config.ts로 만들고 index.html에 링크를 넣습니다.
      pwaAssets: { config: true, overrideManifestIcons: true, injectThemeColor: false },
      manifest: {
        name: 'Penguin',
        short_name: 'Penguin',
        description: '마크다운으로 쓰는 노트 앱',
        lang: 'ko',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#f5f5f4',
        theme_color: '#f5f5f4',
        categories: ['productivity'],
      },
      workbox: {
        // 기본 글꼴(Pretendard)은 설치할 때 미리 받아 두고, 다른 글꼴은 처음 쓸 때 받아 캐시합니다.
        globPatterns: ['**/*.{js,css,html,svg,png,ico}', '**/PretendardVariable*.woff2'],
        globIgnores: ['**/apple-splash-*'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({ request, url }) => request.destination === 'font' || /\.woff2?$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'penguin-fonts',
              expiration: { maxEntries: 2000, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
