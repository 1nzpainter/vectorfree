import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

import runtimeErrorOverlay from '@replit/vite-plugin-runtime-error-modal';
import { prerenderBlogPlugin } from './src/prerender-blog-plugin';

export default defineConfig(async ({ command }) => {
  // PORT and BASE_PATH are only required when serving (dev / preview).
  // During a pure `vite build` they may not be set in CI/CD environments.
  const rawPort = process.env.PORT;
  const basePath = process.env.BASE_PATH ?? '/';

  if (command !== 'build') {
    if (!rawPort) {
      throw new Error('PORT environment variable is required but was not provided.');
    }
    const parsedPort = Number(rawPort);
    if (Number.isNaN(parsedPort) || parsedPort <= 0) {
      throw new Error(`Invalid PORT value: "${rawPort}"`);
    }
    if (!process.env.BASE_PATH) {
      throw new Error('BASE_PATH environment variable is required but was not provided.');
    }
  }

  const port = rawPort ? Number(rawPort) : 3000;

  return {
    base: basePath,
    plugins: [
      react(),
      tailwindcss(),
      runtimeErrorOverlay(),
      prerenderBlogPlugin(),
      ...(process.env.NODE_ENV !== 'production' &&
      process.env.REPL_ID !== undefined
        ? [
            await import('@replit/vite-plugin-cartographer').then((m) =>
              m.cartographer({
                root: path.resolve(import.meta.dirname, '..'),
              }),
            ),
            await import('@replit/vite-plugin-dev-banner').then((m) =>
              m.devBanner(),
            ),
          ]
        : []),
    ],
    define: {
      // Expose STRIPE_PUBLISHABLE_KEY to the client bundle as VITE_STRIPE_PUBLISHABLE_KEY
      'import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY': JSON.stringify(
        process.env.VITE_STRIPE_PUBLISHABLE_KEY ?? process.env.STRIPE_PUBLISHABLE_KEY ?? '',
      ),
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, 'src'),
        '@assets': path.resolve(
          import.meta.dirname,
          '..',
          '..',
          'attached_assets',
        ),
      },
      dedupe: ['react', 'react-dom'],
    },
    root: path.resolve(import.meta.dirname),
    build: {
      outDir: path.resolve(import.meta.dirname, 'dist/public'),
      emptyOutDir: true,
    },
    server: {
      port,
      strictPort: true,
      host: '0.0.0.0',
      allowedHosts: true,
      fs: {
        strict: true,
      },
    },
    preview: {
      port,
      host: '0.0.0.0',
      allowedHosts: true,
    },
  };
});
