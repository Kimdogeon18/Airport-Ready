import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    // These dependencies are first used when a ticket is opened.
    include: ['tesseract.js', 'pdfjs-dist/legacy/build/pdf.mjs'],
  },
  server: {
    headers: {
      'Referrer-Policy': 'no-referrer-when-downgrade',
    },
    proxy: {
      '/api': 'http://127.0.0.1:8000',
    },
  },
})
