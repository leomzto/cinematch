import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';
import tailwindcss from '@tailwindcss/postcss';

const rootDir = __dirname;
const repoRoot = path.resolve(rootDir, '../..');
const frontendSrc = path.resolve(repoRoot, 'apps/frontend/src');

export default defineConfig({
  root: rootDir,
  base: './',
  plugins: [
    react(),
    legacy({
      targets: ['chrome >= 53', 'safari >= 12'],
      modernPolyfills: true,
    }),
  ],
  css: {
    postcss: {
      plugins: [tailwindcss()],
    },
  },
  resolve: {
    alias: {
      '@/context/AuthContext': path.resolve(rootDir, 'src/tv-auth-shim.tsx'),
      '@clerk/nextjs': path.resolve(rootDir, 'src/clerk-shim.ts'),
      '@': frontendSrc,
    },
    dedupe: ['react', 'react-dom'],
  },
  define: {
    'process.env.NEXT_PUBLIC_TV_PACKAGED': JSON.stringify('1'),
    'process.env.NEXT_PUBLIC_API_BASE_URL': JSON.stringify('https://cinematch-azure.vercel.app/api/v1'),
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    outDir: path.resolve(repoRoot, 'tv/dist'),
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2018',
  },
});
