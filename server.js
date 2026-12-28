// server.ts
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import express from "express";
var rawPort = Number(process.env.PORT);
var PORT = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 3e3;
var RATE_LIMIT_WINDOW_MS = 6e4;
var RATE_LIMIT_MAX_REQUESTS = 120;
function resolveCanonicalHttpsHost(rawAppUrl) {
  const trimmed = (rawAppUrl || "").trim();
  if (!trimmed || trimmed === "MY_APP_URL") return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.host || null;
  } catch {
    return null;
  }
}
function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(express.json({ limit: "512kb" }));
  const isProd = process.env.NODE_ENV === "production";
  const enforceCsp = process.env.CSP_ENFORCE === "true";
  const canonicalHost = resolveCanonicalHttpsHost(process.env.APP_URL);
  app.use((req, res, next) => {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    const cspHeaderName = enforceCsp ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only";
    const scriptSrc = enforceCsp ? "script-src 'self' 'unsafe-inline' https://apis.google.com" : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com";
    res.setHeader(
      cspHeaderName,
      `default-src 'self'; ${scriptSrc}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com; frame-src 'self' https://*.firebaseapp.com https://accounts.google.com; object-src 'none'; base-uri 'self';`
    );
    if (isProd) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
      const proto = req.header("x-forwarded-proto");
      if (proto && proto !== "https" && canonicalHost && !canonicalHost.startsWith("localhost") && !canonicalHost.startsWith("127.0.0.1") && (!canonicalHost.startsWith("ais-dev-") || req.hostname === canonicalHost.split(":")[0])) {
        res.redirect(301, `https://${canonicalHost}${req.originalUrl}`);
        return;
      }
    }
    next();
  });
  const apiHits = /* @__PURE__ */ new Map();
  app.use("/api", (req, res, next) => {
    const now = Date.now();
    const ip = req.ip || "unknown";
    const current = apiHits.get(ip);
    if (!current || now >= current.resetAt) {
      apiHits.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
      if (apiHits.size > 5e3) {
        for (const [key, entry] of apiHits.entries()) {
          if (now >= entry.resetAt) apiHits.delete(key);
        }
      }
      next();
      return;
    }
    current.count += 1;
    if (current.count > RATE_LIMIT_MAX_REQUESTS) {
      res.status(429).json({ error: "\u062A\u0645 \u062A\u062C\u0627\u0648\u0632 \u0627\u0644\u062D\u062F \u0627\u0644\u0645\u0633\u0645\u0648\u062D \u0644\u0644\u0637\u0644\u0628\u0627\u062A\u060C \u064A\u0631\u062C\u0649 \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629 \u0644\u0627\u062D\u0642\u0627\u064B." });
      return;
    }
    next();
  });
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.all(
    [
      "/api/contacts",
      "/api/contacts/*",
      "/api/trash",
      "/api/trash/*",
      "/api/change-requests",
      "/api/change-requests/*",
      "/api/documents",
      "/api/documents/*"
    ],
    (_req, res) => {
      res.status(403).json({
        error: "\u063A\u064A\u0631 \u0645\u0635\u0631\u062D \u0628\u062A\u0639\u062F\u064A\u0644 \u0623\u0648 \u062D\u0630\u0641 \u062C\u0647\u0627\u062A \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0639\u0628\u0631 \u0648\u0627\u062C\u0647\u0629 API \u0645\u0628\u0627\u0634\u0631\u0629\u061B \u064A\u062C\u0628 \u0625\u062A\u0645\u0627\u0645 \u062C\u0645\u064A\u0639 \u0627\u0644\u0637\u0644\u0628\u0627\u062A \u0639\u0628\u0631 \u0646\u0638\u0627\u0645 \u0627\u0644\u0645\u0631\u0627\u062C\u0639\u0629 \u0648\u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629 \u0627\u0644\u0645\u0639\u062A\u0645\u062F."
      });
    }
  );
  app.all("/api/*", (_req, res) => {
    res.status(404).json({ error: "\u0646\u0642\u0637\u0629 \u0627\u0644\u0646\u0647\u0627\u064A\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629" });
  });
  return app;
}
async function startServer() {
  if (process.env.NODE_ENV === "production" && !resolveCanonicalHttpsHost(process.env.APP_URL)) {
    console.warn(
      "[Warning] APP_URL is not configured in production; HTTPS redirects are disabled."
    );
  }
  const app = createApp();
  const isDevMode = process.argv.includes("--dev") || process.env.NODE_ENV === "development" || !fs.existsSync(path.resolve(import.meta.dirname, "dist/index.html"));
  if (isDevMode) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        allowedHosts: [".run.app", "localhost", "127.0.0.1"]
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, "dist");
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, "/");
          if (normalized.includes("/assets/")) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          } else if (normalized.endsWith("/index.html") || normalized.endsWith("/sw.js") || normalized.endsWith("/registerSW.js") || normalized.endsWith("/manifest.webmanifest")) {
            res.setHeader("Cache-Control", "no-cache");
          }
        }
      })
    );
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/")) {
        next();
        return;
      }
      if (req.path.startsWith("/assets/") || /\.(?:js|mjs|css|map|png|jpg|jpeg|svg|ico|webp|woff|woff2|json|webmanifest|wasm)$/i.test(
        req.path
      )) {
        res.status(404).type("text/plain").send("Not Found");
        return;
      }
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(distDir, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT} (${isDevMode ? "dev+vite" : "production"})`);
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void startServer();
}
export {
  createApp
};
