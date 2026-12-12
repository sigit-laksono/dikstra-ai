import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Port tetap: server.ts hanya menerima Origin dev http://localhost:5173 /
    // http://127.0.0.1:5173 (guard CSRF milestone 7). Port lain = 403.
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        // Server hanya bind 127.0.0.1; "localhost" bisa diresolve ke ::1 dan gagal konek.
        // DIKSTRA_API_TARGET untuk backend di port lain (mis. uji di PORT=3100).
        target: process.env.DIKSTRA_API_TARGET ?? 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
    },
  },
})
