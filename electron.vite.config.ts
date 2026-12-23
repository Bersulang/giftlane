import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import pkg from './package.json'

export default defineConfig({
  main: {},
  // sandbox 下的 preload 只能是 CommonJS
  preload: { build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].js' } } } },
  renderer: { plugins: [react()], define: { __APP_VERSION__: JSON.stringify(pkg.version) } }
})
