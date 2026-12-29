import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  return {
    base: env.VITE_BASE_PATH || '/',
    plugins: [react(), tailwindcss()],
    // The linked tax engine is CommonJS, so the dev server has to pre-bundle it.
    optimizeDeps: { include: ['@tax-break/tax-engine'] },
    server: {
      proxy: {
        '/api': 'http://localhost:4000',
      },
    },
  }
})
