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
  '/sonora-archive-webgl.js',
  '/sonora-archive-cinema.js',
  '/sonora-archive-canvas.js',
  '/sonora-archive-chunk.js',
]);

function safeResolve(baseDir, relPath) {
  const resolved = path.resolve(baseDir, relPath.replace(/^\/+/, ''));
  if (!resolved.startsWith(baseDir + path.sep) && resolved !== baseDir) return null;
  return resolved;
}

const conceptImagesDir = path.join(__dirname, 'src', 'assets', 'images');

const CONCEPT_ITEMS = [
  {
    num: '01',
    title: 'Visual Constellation Atlas',
    subtitle: '2D spatial star-chart clustering 487 visuals into glowing named realms',
    img: '/concept-images/sonora_constellation_atlas_1797822166216.jpg',
    points: [
      'Clusters all 487 visuals into 6 softly glowing named nebulae (Hi-Fi Hardware, 3D Worlds, Aerospace & Lab, Retro OS, Organic & Bio, Mastering DSP)',
      'Floating live 16:9 preview card on node focus with instant Load Visual action',
      'Clean top search + unboxed bottom mood filter bar without wall-of-cards scrolling',
    ],
  },
  {
    num: '02',
    title: 'Cinema Spotlight & Cover-Flow Vault',
    subtitle: 'Wide live audition stage paired with a tactile horizontal vinyl-crate carousel',
    img: '/concept-images/sonora_cinema_vault_1797822165156.jpg',
    points: [
      'Top 60% live spotlight stage with Prev, Next, and high-contrast Load Visual controls',
      'Bottom tactile 3D horizontal cover-flow shelf with subtle dark glass reflections',
      '5 streamlined realm tabs that translate naturally to one-thumb horizontal swiping on mobile',
    ],
  },
  {
    num: '03',
    title: 'Command Palette & Live Split-Deck',
    subtitle: 'Instant vibe, hardware, and color search with a live preview split-pane',
    img: '/concept-images/sonora_command_splitdeck_1797822168724.jpg',
    points: [
      'Raycast/DAW-style instant search with inline 2D/3D, Warm/Cool/Minimal/Hardware toggles, and color mood swatches',
      'Scannable left preset list with crisp 16:9 micro-thumbnails and keyboard focus',
      'Large right-hand live animated preview paired with a 4-card Similar Vibes discovery strip',
    ],
  },
  {
    num: '04',
    title: 'Tactile Studio Mood Dial & Vibe Pad',
    subtitle: 'Rotary Realm Selector + 2D XY Vibe Pad curating a calm 3×3 grid of 9 matches',
    img: '/concept-images/sonora_studio_mood_dial_1797822169154.jpg',
    points: [
      'Knurled rotary Realm Selector dial inspired by studio mastering hardware',
      '2D XY Vibe Pad (Minimal ↔ Dense × Warm Analog ↔ Cool Sci-Fi) replaces endless scrollbars',
      'Dynamically surfaces the top 9 matching visuals with a single Reshuffle 9 control',
    ],
  },
  {
    num: '05',
    title: 'Editorial Contact Sheet & Floating Jump Bar',
    subtitle: 'Sidebar-free museum-grade horizontal chapter strips with a thumb-zone quick-jump dock',
    img: '/concept-images/sonora_editorial_contact_sheet_1797822169420.jpg',
    points: [
      'Zero sidebar clutter—5 clean top lens tabs (Featured, Hardware Decks, 3D Worlds, Lab & Data, Art & Retro)',
      'Breathable horizontal curated chapter strips with large borderless 16:9 previews',
      'Floating bottom quick-jump dock (Jump to Realm · 487 Visuals · Shuffle) tailored for both ultrawide and mobile thumbs',
    ],
  },
];

function renderConceptsHtml() {
  const cards = CONCEPT_ITEMS.map((c) => `
    <article class="card">
      <button type="button" class="img-wrap" data-src="${c.img}" data-title="${c.num}. ${c.title}" aria-label="Expand ${c.title}">
        <img src="${c.img}" alt="${c.title} UI mockup" loading="eager">
        <span class="zoom-hint">Click to view fullscreen</span>
      </button>
      <div class="meta">
        <div class="kicker">Concept ${c.num}</div>
        <h2>${c.title}</h2>
        <p class="sub">${c.subtitle}</p>
        <ul>${c.points.map((p) => `<li>${p}</li>`).join('')}</ul>
      </div>
    </article>
  `).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sonora Directory — 5 Visual UI Concepts</title>
<style>
  :root { color-scheme: dark; --bg:#090a0e; --surface:#111319; --border:rgba(255,255,255,.1); --fg:#f4f1ea; --muted:#9ca3af; --gold:#e5b96e; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--fg); font:15px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif; }
  header { position:sticky; top:0; z-index:20; display:flex; align-items:center; justify-content:space-between; gap:16px; padding:16px clamp(16px,4vw,48px); background:rgba(9,10,14,.88); backdrop-filter:blur(12px); border-bottom:1px solid var(--border); }
  .brand { font-size:17px; font-weight:650; letter-spacing:-.01em; }
  .back { color:var(--gold); text-decoration:none; font-size:13.5px; font-weight:500; padding:8px 14px; border:1px solid rgba(229,185,110,.35); border-radius:8px; }
  .back:hover { background:rgba(229,185,110,.1); }
  main { max-width:1440px; margin:0 auto; padding:28px clamp(16px,4vw,48px) 72px; }
  .intro { max-width:740px; margin:0 0 32px; color:var(--muted); }
  .intro h1 { margin:0 0 8px; color:var(--fg); font-size:clamp(24px,3vw,34px); letter-spacing:-.02em; }
  .grid { display:grid; gap:32px; }
  .card { display:grid; grid-template-columns:minmax(0,1.65fr) minmax(280px,1fr); gap:24px; align-items:center; background:var(--surface); border:1px solid var(--border); border-radius:16px; padding:20px; }
  @media (max-width: 960px) { .card { grid-template-columns:1fr; padding:14px; gap:16px; } }
  .img-wrap { position:relative; display:block; width:100%; padding:0; border:1px solid rgba(255,255,255,.12); border-radius:12px; overflow:hidden; background:#050608; cursor:zoom-in; }
  .img-wrap img { display:block; width:100%; aspect-ratio:16/9; object-fit:cover; transition:transform .2s ease; }
  .img-wrap:hover img { transform:scale(1.015); }
  .zoom-hint { position:absolute; right:12px; bottom:12px; padding:5px 10px; border-radius:6px; background:rgba(0,0,0,.72); color:#fff; font-size:12px; backdrop-filter:blur(6px); }
  .kicker { color:var(--gold); font-size:12px; font-weight:600; letter-spacing:.08em; text-transform:uppercase; margin-bottom:6px; }
  .meta h2 { margin:0 0 6px; font-size:22px; letter-spacing:-.015em; }
  .sub { margin:0 0 14px; color:var(--muted); font-size:14.5px; }
  ul { margin:0; padding-left:18px; color:#d4d4d8; display:grid; gap:8px; font-size:14px; }
  .lightbox { position:fixed; inset:0; z-index:100; display:none; align-items:center; justify-content:center; flex-direction:column; gap:12px; padding:24px; background:rgba(4,5,8,.94); backdrop-filter:blur(10px); }
  .lightbox.open { display:flex; }
  .lightbox img { max-width:96vw; max-height:84vh; border-radius:12px; border:1px solid var(--border); }
  .lb-bar { display:flex; align-items:center; justify-content:space-between; width:min(1280px,96vw); }
  .lb-close { background:transparent; color:#fff; border:1px solid var(--border); border-radius:8px; padding:8px 14px; font-size:14px; cursor:pointer; }
</style>
</head>
<body>
  <header>
    <div class="brand">Sonora · Directory UI Concepts</div>
    <a class="back" href="/renderer/index.html">← Back to Sonora Studio</a>
  </header>
  <main>
    <div class="intro">
      <h1>Five Visual Concepts for 487 Visuals</h1>
      <p>Click any preview to inspect fullscreen. Pick a favorite direction—or mix and match elements across concepts for the final directory build.</p>
    </div>
    <section class="grid">${cards}</section>
  </main>
  <div class="lightbox" id="lb" role="dialog" aria-modal="true">
    <div class="lb-bar"><strong id="lbTitle"></strong><button type="button" class="lb-close" id="lbClose">Close (Esc)</button></div>
    <img id="lbImg" src="" alt="">
  </div>
  <script>
    const lb = document.getElementById('lb'), lbImg = document.getElementById('lbImg'), lbTitle = document.getElementById('lbTitle');
    document.querySelectorAll('.img-wrap').forEach(btn => btn.addEventListener('click', () => {
      lbImg.src = btn.dataset.src; lbImg.alt = btn.dataset.title; lbTitle.textContent = btn.dataset.title; lb.classList.add('open');
    }));
    const close = () => lb.classList.remove('open');
    document.getElementById('lbClose').onclick = close;
    lb.onclick = (e) => { if (e.target === lb) close(); };
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  </script>
</body>
</html>`;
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

  if (urlPath === '/concepts' || urlPath === '/concepts/') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    });
    res.end(renderConceptsHtml());
    return;
  }

  let filePath = null;
  if (ROOT_STANDALONE_FILES.has(urlPath)) {
    filePath = safeResolve(__dirname, urlPath.slice(1));
  } else if (urlPath.startsWith('/concept-images/')) {
    filePath = safeResolve(conceptImagesDir, urlPath.slice('/concept-images/'.length));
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
