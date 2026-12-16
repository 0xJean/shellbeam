import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  clearScreen: false,
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, '/')
          if (normalizedId.includes('node_modules/react') || normalizedId.includes('node_modules/scheduler')) {
            return 'vendor-react'
          }
          if (normalizedId.includes('node_modules/@tauri-apps') || normalizedId.includes('node_modules/@choochmeque')) {
            return 'vendor-tauri'
          }
          if (normalizedId.includes('node_modules/@xterm')) {
            return 'vendor-terminal'
          }
          if (normalizedId.includes('node_modules/framer-motion')) {
            return 'vendor-motion'
          }
          if (normalizedId.includes('node_modules/lucide-react')) {
            return 'vendor-icons'
          }
          if (normalizedId.includes('node_modules/jszip')) {
            return 'vendor-jszip'
          }
          if (normalizedId.includes('/src/lib/locales/en.ts')) {
            return 'locale-en'
          }
          if (normalizedId.includes('/src/lib/locales/zh-CN.ts')) {
            return 'locale-zh'
          }
          // Forms and the translator are shared by the assistant and the workspace.
          // Give them a stable owner instead of pulling one feature into the other.
          if (normalizedId.includes('/src/components/ui/') || normalizedId.endsWith('/src/lib/i18n.tsx') || normalizedId.endsWith('/src/lib/utils.ts')) {
            return 'shared-ui'
          }
          if (normalizedId.includes('/src/components/ai-') || normalizedId.includes('/src/lib/ai-')) {
            return 'feature-ai'
          }
          if (normalizedId.includes('/src/components/workspace/')) {
            return 'feature-workspace'
          }
        },
      },
    },
    // Local Tauri webview asset bundle; keep a realistic ceiling after splitting
    // vendor, locale, and feature chunks so Vite warns on unexpected bundle spikes.
    chunkSizeWarningLimit: 1000,
  },
  test: {
    // Node's native test runner owns scripts/*.test.mjs and Agent publisher
    // tests. Vitest cannot count their TAP failures or preserve file: URLs.
    globals: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: [
            'src/lib/{command-risk,ai-redact,ai-file-backup,ssh-config-filter}.prop.test.ts',
            'src/contexts/sessions-context.prop.test.ts',
            'src/lib/{ai-file-backup,ai-host-facts,ai-suggestions,collection-limits,command-risk,companion,connection-failure,file-icons,host-billing,host-grouping,host-identity,host-ops-filters,host-search,invoke-error,komari-mapping,metric-series,server-console,snippet-variables,ssh-config-filter,workspace,workspace-overview-display,workspace-recommendations}.test.ts',
          ],
        },
      },
      {
        extends: true,
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          setupFiles: './src/test/setup.ts',
          include: ['src/**/*.{test,spec}.{ts,tsx}'],
          exclude: [
            'src/lib/{command-risk,ai-redact,ai-file-backup,ssh-config-filter}.prop.test.ts',
            'src/contexts/sessions-context.prop.test.ts',
            'src/lib/{ai-file-backup,ai-host-facts,ai-suggestions,collection-limits,command-risk,companion,connection-failure,file-icons,host-billing,host-grouping,host-identity,host-ops-filters,host-search,invoke-error,komari-mapping,metric-series,server-console,snippet-variables,ssh-config-filter,workspace,workspace-overview-display,workspace-recommendations}.test.ts',
          ],
        },
      },
    ],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 1421,
    strictPort: true,
    // Loopback by default. `tauri ios dev --force-ip-prompt` and `tauri android dev`
    // on a physical device set TAURI_DEV_HOST to the LAN IP the device connects to.
    host: process.env.TAURI_DEV_HOST || '127.0.0.1',
  },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
})
