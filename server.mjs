import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rendererDir = path.join(__dirname, 'app', 'renderer');
const rootNodeModules = path.join(__dirname, 'node_modules');
const appNodeModules = path.join(__dirname, 'app', 'node_modules');
const PORT = Number(process.env.PORT || 3000);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const ROOT_STANDALONE_FILES = new Set([
  '/sonora-standalone.html',
  '/sonora-standalone-full.html',
  '/sonora-archive-webgl.js',
  '/sonora-archive-cinema.js',
  '/sonora-archive-canvas.js',
]);

function safeResolve(baseDir, relPath) {
  const resolved = path.resolve(baseDir, relPath.replace(/^\/+/, ''));
  if (!resolved.startsWith(baseDir + path.sep) && resolved !== baseDir) return null;
  return resolved;
}

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (urlPath === '/' || urlPath === '/index.html') {
    const qIdx = (req.url || '').indexOf('?');
    const search = qIdx >= 0 ? req.url.slice(qIdx) : '';
    res.writeHead(302, { Location: `/renderer/index.html${search}` });
    res.end();
    return;
  }

  let filePath = null;
  if (ROOT_STANDALONE_FILES.has(urlPath)) {
    filePath = safeResolve(__dirname, urlPath.slice(1));
  } else if (urlPath.startsWith('/renderer/')) {
    filePath = safeResolve(rendererDir, urlPath.slice('/renderer/'.length));
  } else if (urlPath.startsWith('/node_modules/')) {
    const sub = urlPath.slice('/node_modules/'.length);
    const appCandidate = safeResolve(appNodeModules, sub);
    const rootCandidate = safeResolve(rootNodeModules, sub);
    if (appCandidate && fs.existsSync(appCandidate)) filePath = appCandidate;
    else if (rootCandidate && fs.existsSync(rootCandidate)) filePath = rootCandidate;
  } else {
    // Fallback for direct root asset requests
    const candidate = safeResolve(rendererDir, urlPath);
    if (candidate && fs.existsSync(candidate)) filePath = candidate;
  }

  if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
  });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Sonora Studio server listening on http://localhost:${PORT}`);
});
