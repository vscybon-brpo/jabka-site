import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { authMiddleware, registerRoutes } from './auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');
const staticDir = path.join(rootDir, 'jabka.to');

const app = express();
const port = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));
app.use(cookieParser());
app.use(authMiddleware);

registerRoutes(app);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'jabka-site' });
});

// Small helper script injected into HTML pages so the static mirror can use our real auth.
const injectScript = `
<script src="/__auth_bridge.js" defer></script>
`;

function serveHtmlFile(res, filePath) {
  let html = fs.readFileSync(filePath, 'utf8');
  if (html.includes('</body>')) {
    html = html.replace('</body>', `${injectScript}</body>`);
  } else {
    html += injectScript;
  }
  res.type('html').send(html);
}

app.get('/__auth_bridge.js', (_req, res) => {
  const file = path.join(rootDir, 'web', 'auth-bridge.js');
  res.type('application/javascript').send(fs.readFileSync(file, 'utf8'));
});

app.get('/auth', (_req, res) => {
  serveHtmlFile(res, path.join(rootDir, 'web', 'auth.html'));
});
app.get('/auth.html', (_req, res) => {
  serveHtmlFile(res, path.join(rootDir, 'web', 'auth.html'));
});
app.get('/account', (_req, res) => {
  serveHtmlFile(res, path.join(rootDir, 'web', 'account.html'));
});
app.get('/account.html', (_req, res) => {
  serveHtmlFile(res, path.join(rootDir, 'web', 'account.html'));
});

// Serve static mirror. HTML files get the auth bridge injected.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const urlPath = decodeURIComponent(req.path);
  if (urlPath.startsWith('/api/')) return next();

  let rel = urlPath === '/' ? '/index.html' : urlPath;
  const candidate = path.join(staticDir, rel);

  // Prevent path traversal.
  if (!candidate.startsWith(staticDir)) return next();

  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    if (candidate.endsWith('.html')) return serveHtmlFile(res, candidate);
    return res.sendFile(candidate);
  }

  // Fallback for SPA-like paths: try .html
  const htmlCandidate = candidate.endsWith('.html') ? candidate : candidate + '.html';
  if (fs.existsSync(htmlCandidate) && fs.statSync(htmlCandidate).isFile()) {
    return serveHtmlFile(res, htmlCandidate);
  }

  return next();
});

app.use(express.static(staticDir, { extensions: ['html'] }));

app.use((req, res) => {
  res.status(404).type('html').send('<!doctype html><meta charset="utf-8"><title>404</title><body style="background:#0f1418;color:#fff;font-family:Arial;padding:40px"><h1>404</h1><p>Страница не найдена.</p><a href="/" style="color:#7CFF6B">На главную</a></body>');
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'INTERNAL_ERROR' });
});

app.listen(port, () => {
  console.log(`Jabka site running on http://localhost:${port}`);
  console.log(`Auth page: http://localhost:${port}/auth`);
});
