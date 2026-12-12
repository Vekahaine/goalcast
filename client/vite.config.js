import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const API = process.env.GOALCAST_API ?? 'http://localhost:3001'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/socket.io': { target: API, ws: true },
      '/api': API,
      '/audio': API,
      '/media': API
    }
  },
  build: { chunkSizeWarningLimit: 900 }
})
