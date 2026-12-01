import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  build: {
    rollupOptions: {
      output: {
        // Emit URL-safe asset filenames (no spaces, '+', or capitals) so production hosts and CDNs
        // can't mis-handle them. Source filenames are NOT renamed; only the built copies.
        assetFileNames: (asset: { names?: string[]; name?: string }) => {
          const original = asset.names?.[0] ?? asset.name ?? 'asset'
          const dot = original.lastIndexOf('.')
          const stem = (dot > 0 ? original.slice(0, dot) : original)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'asset'
          const ext = dot > 0 ? original.slice(dot).toLowerCase() : ''
          return `assets/${stem}-[hash]${ext.replace(/[^a-z0-9.]/g, '')}`
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
