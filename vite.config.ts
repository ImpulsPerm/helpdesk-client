import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:9092',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('origin', 'http://localhost:9092')
          })
        },
      },
      '/files': {
        target: 'http://localhost:9092',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('origin', 'http://localhost:9092')
          })
        },
      },
      '/uploads': {
        target: 'http://localhost:9092',
        changeOrigin: true,
      },
      '/media': {
        target: 'http://localhost:9092',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:9092',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
})
