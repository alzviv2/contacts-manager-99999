import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';

const rawPort = Number(process.env.PORT);
const PORT = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 3000;

function resolveCanonicalHttpsHost(rawAppUrl: string | undefined): string | null {
  const trimmed = (rawAppUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.host || null;
  } catch {
    return null;
  }
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  const isProd = process.env.NODE_ENV === 'production';
  const enforceCsp = process.env.CSP_ENFORCE === 'true';
  const canonicalHost = resolveCanonicalHttpsHost(process.env.APP_URL);

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    // Note: Removing 'unsafe-eval' when CSP_ENFORCE=true requires testing because Vite may need it in dev mode.
    // Note: Removing 'unsafe-inline' requires per-request nonces or hashes.
    const cspHeaderName = enforceCsp
      ? 'Content-Security-Policy'
      : 'Content-Security-Policy-Report-Only';
    const scriptSrc = enforceCsp
      ? "script-src 'self' 'unsafe-inline' https://apis.google.com"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com";
    res.setHeader(
      cspHeaderName,
      `default-src 'self'; ${scriptSrc}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com; frame-src 'self' https://*.firebaseapp.com https://accounts.google.com; object-src 'none'; base-uri 'self';`
    );
    if (isProd) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      const proto = req.header('x-forwarded-proto');
      if (
        proto &&
        proto !== 'https' &&
        canonicalHost &&
        !canonicalHost.startsWith('localhost') &&
        !canonicalHost.startsWith('127.0.0.1')
      ) {
        res.redirect(301, `https://${canonicalHost}${req.originalUrl}`);
        return;
      }
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not Found' });
  });

  return app;
}

async function startServer() {
  if (process.env.NODE_ENV === 'production' && !resolveCanonicalHttpsHost(process.env.APP_URL)) {
    console.warn(
      '[Warning] APP_URL is not configured in production; HTTPS redirects are disabled.'
    );
  }
  const app = createApp();
  const isDevMode =
    process.argv.includes('--dev') ||
    process.env.NODE_ENV === 'development' ||
    !fs.existsSync(path.resolve(import.meta.dirname, 'dist/index.html'));

  if (isDevMode) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        allowedHosts: ['.run.app', 'localhost', '127.0.0.1'],
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (
            normalized.endsWith('/index.html') ||
            normalized.endsWith('/sw.js') ||
            normalized.endsWith('/registerSW.js') ||
            normalized.endsWith('/manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      if (
        req.path.startsWith('/assets/') ||
        /\.(?:js|mjs|css|map|png|jpg|jpeg|svg|ico|webp|woff|woff2|json|webmanifest|wasm)$/i.test(
          req.path
        )
      ) {
        res.status(404).type('text/plain').send('Not Found');
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT} (${isDevMode ? 'dev+vite' : 'production'})`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void startServer();
}
