/**
 * Local preview (not used by Devvit): `npm run preview:local`, then open
 * http://localhost:7474/game.html or /splash.html. /api/* is served by
 * scripts/preview/mock-api.ts using the real handlers + an in-memory store.
 */
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: resolve(import.meta.dirname, 'src/client'),
  plugins: [
    react(),
    {
      name: 'guards-mock-api',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (!req.url?.startsWith('/api/')) return next();
          const mod = (await server.ssrLoadModule(resolve(import.meta.dirname, 'scripts/preview/mock-api.ts'))) as {
            handle: (rq: typeof req, rs: typeof res) => Promise<void>;
          };
          await mod.handle(req, res);
        });
      },
    },
  ],
  server: { port: 7474, strictPort: true, fs: { allow: [import.meta.dirname] } },
});
