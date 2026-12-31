// Библиотечная сборка редактора туннеля для встраивания: один IIFE-файл + один CSS.
// Без dev-сервера, без src/mcp и src/ai, без Tailwind: страница кабинета отдаёт CSP
// `script-src 'self'; style-src 'self'`, поэтому CSS — отдельным файлом, не инъекцией.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  publicDir: false, // public/ основного приложения в бандл не нужен
  define: { 'process.env.NODE_ENV': '"production"' },
  // Пустой список перебивает postcss.config.js репо (там Tailwind основного приложения).
  css: { postcss: { plugins: [] } },
  build: {
    outDir: 'dist-tunnel',
    emptyOutDir: true,
    target: 'es2020',
    cssCodeSplit: false,
    lib: {
      entry: 'src/tunnel/main.tsx',
      formats: ['iife'],
      name: 'TunnelEditor',
      fileName: () => 'tunnel-editor.js',
      cssFileName: 'tunnel-editor',
    },
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
  },
});
