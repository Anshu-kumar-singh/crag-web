import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // forwards /api/* calls to your FastAPI server, so there are no CORS problems in dev
    proxy: { '/api': 'http://localhost:8000' },
  },
})