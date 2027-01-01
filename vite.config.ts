import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
      dedupe: [
        'react',
        'react-dom',
        'react-router-dom',
        'react-i18next',
        'i18next',
        '@tanstack/react-query',
        'react-helmet-async',
        'motion',
      ],
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-router-dom',
        'react-helmet-async',
        'react-i18next',
        'i18next',
        '@tanstack/react-query',
        '@supabase/supabase-js',
        'lucide-react',
        'motion/react',
        'react-hook-form',
        '@hookform/resolvers/zod',
        'zod',
        'html-to-image',
        'qrcode',
      ],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom', 'react-helmet-async'],
            supabase: ['@supabase/supabase-js'],
            icons: ['lucide-react'],
            i18n: ['i18next', 'react-i18next'],
            query: ['@tanstack/react-query'],
            motion: ['motion'],
          },
        },
      },
    },
  };
});
