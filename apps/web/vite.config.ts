import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { target: 'safari16', sourcemap: false },
  server: {
    cors: false,
    proxy: {
      // Fastify compares Origin with Host. Preserve the browser's port on proxied requests.
      '/api': {
        target: `http://127.0.0.1:${Number(process.env.PORT ?? 4318)}`,
        changeOrigin: false,
      },
    },
  },
})
