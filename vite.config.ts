import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  base: mode === 'web' ? './' : '/',
  optimizeDeps: {
    // The full application graph is large enough to make Vite's dev-time
    // dependency discovery stall. Keep the prebundle set explicit instead.
    noDiscovery: true,
    include: [
      '@pixiv/three-vrm',
      '@tauri-apps/api',
      '@tauri-apps/plugin-dialog',
      '@tauri-apps/plugin-fs',
      'exceljs',
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'three',
    ],
  },
}))
