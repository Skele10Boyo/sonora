import { dynamicsTuner, DYNAMICS_PRESETS } from './dynamics-tuner.js';
import { ambientBackdrop } from './ambient-backdrop.js';
// Sonora v8.0.0 Sovereign — Revolutionary UI Navigability & Tuning Suite
// Features:
//  1. Spotlight Command Palette (Ctrl+K / Cmd+K / '/' or topbar Search button)
//     Instant fuzzy search across all 374 environments, hardware decks, EQs & 3D Worlds.
//  2. Gemini Ambient Chromatic Orbs toggle ('O' or ✦ Orbs)
//  3. Universal Dynamics & Motion Tuning Drawer ('Shift+D' or ⚡ Dynamics)

import { PRESETS, WORLD_3D_PRESETS } from './presets.js';

export function initSovereignUX(applyPresetById, getCurrentPresetId) {
  const ALL_PRESETS = [...PRESETS, ...WORLD_3D_PRESETS];

  // 1. Inject Spotlight Command Palette into DOM
  const paletteEl = document.createElement('div');
  paletteEl.id = 'sovereignPalette';
  paletteEl.className = 'sov-palette hidden';
  paletteEl.innerHTML = `
    <div class="sov-backdrop" data-close="1"></div>
    <div class="sov-modal" role="dialog" aria-label="Sonora Spotlight Command Palette">
      <div class="sov-search-row">
        <span class="sov-search-icon">⌘</span>
        <input id="sovSearchInput" type="text" placeholder="Search ${ALL_PRESETS.length} environments, Sony decks, mastering EQs, 3D worlds…" autocomplete="off" spellcheck="false" />
        <kbd class="sov-kbd">ESC</kbd>
      </div>
      <div class="sov-chips" id="sovChips"></div>
      <div class="sov-results" id="sovResults"></div>
      <div class="sov-footer">
        <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
        <span><kbd>Enter</kbd> Launch</span>
        <span id="sovCount" class="sov-count">${ALL_PRESETS.length} Environments Ready</span>
      </div>
    </div>
  `;
  document.body.appendChild(paletteEl);

  const stageWrap = document.getElementById('stageWrap') || document.body;

  // Add topbar buttons cleanly into .top-right
  const topRight = document.querySelector('.top-right');
  if (topRight) {
    const btnSearch = document.createElement('button');
    btnSearch.className = 'action-pill sov-search-pill';
    btnSearch.id = 'btnSovSearch';
    btnSearch.title = `Spotlight Search across all ${ALL_PRESETS.length} Environments & EQs (Ctrl+K)`;
    btnSearch.innerHTML = `<span>Search</span><kbd class="sov-kbd">Ctrl K</kbd>`;
    topRight.insertBefore(btnSearch, topRight.firstChild);
    btnSearch.addEventListener('click', () => openPalette());
  }

  const input = document.getElementById('sovSearchInput');
  const resultsEl = document.getElementById('sovResults');
  const chipsEl = document.getElementById('sovChips');
  const countEl = document.getElementById('sovCount');

  const featuredCats = [
    'All', 'Mastering Equalizers', 'Flagship Hi-Fi Decks', 'Cinematic Realms',
    'Quantum & Cosmos', 'Living Bioluminescence', 'Synthwave & Arcade',
    'Kinetic Sculptures', 'Hypercar Cockpits', 'Stage & Architecture',
    'Next-Gen DSP', 'Car Audio & EQs', 'Hardware Decks', '3D Worlds',
  ];

  let activeCat = 'All';
  let filtered = ALL_PRESETS;
  let selIdx = 0;

  function renderChips() {
    chipsEl.innerHTML = featuredCats.map((c) =>
      `<button class="sov-chip${c === activeCat ? ' active' : ''}" data-cat="${c}">${c}</button>`
    ).join('');
  }

  function renderResults() {
    const q = (input.value || '').trim().toLowerCase();
    filtered = ALL_PRESETS.filter((p) => {
      if (activeCat !== 'All' && p.category !== activeCat) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.tag || '').toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });
    if (selIdx >= filtered.length) selIdx = Math.max(0, filtered.length - 1);
    countEl.textContent = `${filtered.length} / ${ALL_PRESETS.length} Environments`;

    const slice = filtered.slice(0, 80);
    resultsEl.innerHTML = slice.map((p, i) => `
      <button class="sov-item${i === selIdx ? ' selected' : ''}" data-id="${p.id}" data-idx="${i}">
        <span class="sov-dot" style="background:${p.accent || '#38bdf8'}"></span>
        <span class="sov-item-main">
          <strong>${p.name}</strong>
          <small>${p.tag || ''}</small>
        </span>
        <span class="sov-cat-badge">${p.category}</span>
      </button>
    `).join('') || '<div class="sov-empty">No matching environments found.</div>';
  }

  function openPalette() {
    paletteEl.classList.remove('hidden');
    input.value = '';
    selIdx = 0;
    renderChips();
    renderResults();
    setTimeout(() => input.focus(), 10);
  }

  function closePalette() {
    paletteEl.classList.add('hidden');
  }

  function selectPreset(id) {
    closePalette();
    if (applyPresetById) applyPresetById(id);
  }

  chipsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.sov-chip');
    if (!btn) return;
    activeCat = btn.dataset.cat;
    selIdx = 0;
    renderChips();
    renderResults();
  });

  resultsEl.addEventListener('click', (e) => {
    const item = e.target.closest('.sov-item');
    if (item) selectPreset(item.dataset.id);
  });

  paletteEl.addEventListener('click', (e) => {
    if (e.target.dataset.close) closePalette();
  });

  input.addEventListener('input', () => {
    selIdx = 0;
    renderResults();
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      selIdx = Math.min(Math.min(filtered.length, 80) - 1, selIdx + 1);
      renderResults();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selIdx = Math.max(0, selIdx - 1);
      renderResults();
    } else if (e.key === 'Enter' && filtered[selIdx]) {
      e.preventDefault();
      selectPreset(filtered[selIdx].id);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closePalette();
    }
  });

  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    const editing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (paletteEl.classList.contains('hidden')) openPalette();
      else closePalette();
    } else if (e.key === '/' && !editing) {
      const gal = document.getElementById('gallery');
      if (!gal || !gal.classList.contains('open')) {
        e.preventDefault();
        openPalette();
      }
    }
  });

  // 2. Live Gemini Ambient Chromatic Constellation Canvas behind AudioMotion transparent stage
  const ambCanvas = document.createElement('canvas');
  ambCanvas.id = 'sovAmbientCanvas';
  ambCanvas.className = 'stage-layer sov-ambient-layer';
  ambCanvas.setAttribute('aria-hidden', 'true');
  stageWrap.insertBefore(ambCanvas, stageWrap.firstChild);
  const ambCtx = ambCanvas.getContext('2d');
  const stageAMEl = document.getElementById('stageAM');
  let ambW = 1, ambH = 1, ambLast = performance.now();

  function resizeAmb() {
    const r = stageWrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ambW = Math.max(1, Math.floor(r.width));
    ambH = Math.max(1, Math.floor(r.height));
    ambCanvas.width = Math.floor(ambW * dpr);
    ambCanvas.height = Math.floor(ambH * dpr);
    ambCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resizeAmb();
  window.addEventListener('resize', resizeAmb);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resizeAmb).observe(stageWrap);
  }

  function tickAmb(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - ambLast) / 1000));
    ambLast = now;
    const amVisible = !stageAMEl || !stageAMEl.classList.contains('hidden-layer');
    if (ambientBackdrop.enabled && amVisible && !document.hidden) {
      ambientBackdrop.render(ambCtx, ambW, ambH, Math.max(0.12, dynamicsTuner.liveEnergy), dt * dynamicsTuner.params.motionSpeed);
    } else if (!ambientBackdrop.enabled) {
      ambCtx.clearRect(0, 0, ambW, ambH);
    }
    requestAnimationFrame(tickAmb);
  }
  requestAnimationFrame(tickAmb);

  function syncAmbientPalette(presetId) {
    const p = ALL_PRESETS.find((x) => x.id === presetId);
    if (p) ambientBackdrop.setPalette(p.palette, p.accent);
  }
  if (getCurrentPresetId) syncAmbientPalette(getCurrentPresetId());

  if (topRight) {
    const btnOrbs = document.createElement('button');
    btnOrbs.className = 'action-pill active';
    btnOrbs.id = 'btnSovOrbs';
    btnOrbs.title = 'Toggle Gemini Ambient Chromatic Orbs Backdrop (O)';
    btnOrbs.innerHTML = '<span>✦ Orbs</span>';
    topRight.insertBefore(btnOrbs, topRight.children[2] || null);
    const flipOrbs = () => {
      ambientBackdrop.enabled = !ambientBackdrop.enabled;
      btnOrbs.classList.toggle('active', ambientBackdrop.enabled);
      document.getElementById('btnSovDrawerOrbs')?.classList.toggle('active', ambientBackdrop.enabled);
    };
    btnOrbs.addEventListener('click', flipOrbs);
    window.addEventListener('keydown', (e) => {
      if (e.key.toLowerCase() === 'o' && !e.ctrlKey && !e.metaKey && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
        flipOrbs();
      }
    });
  }

  // 3. Universal Dynamics & Motion Tuning Drawer (toggle via 'D' or topbar ⚡ Dynamics button)
  const dynEl = document.createElement('aside');
  dynEl.id = 'sovDynamicsDrawer';
  dynEl.className = 'sov-dyn-drawer hidden';
  dynEl.setAttribute('aria-label', 'Universal Visualizer Dynamics & Motion Tuner');

  const sliderDefs = [
    { key: 'sensitivity', label: 'Sensitivity (Gain)', min: 0.25, max: 4.0, step: 0.05, fmt: (v) => v.toFixed(2) + '×' },
    { key: 'gamma',       label: 'Peak Lift (Lower = Higher Peaks)', min: 0.40, max: 1.80, step: 0.02, fmt: (v) => v.toFixed(2) },
    { key: 'rangeScale',  label: 'Range of Motion', min: 0.40, max: 2.20, step: 0.05, fmt: (v) => v.toFixed(2) + '×' },
    { key: 'motionSpeed', label: 'Motion Speed', min: 0.15, max: 3.00, step: 0.05, fmt: (v) => v.toFixed(2) + '×' },
    { key: 'smoothing',   label: 'Response Smoothing', min: 0.00, max: 0.90, step: 0.02, fmt: (v) => Math.round(v * 100) + '%' },
    { key: 'noiseFloor',  label: 'Noise Gate Floor', min: 0.00, max: 0.30, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' },
    { key: 'bassBoost',   label: 'Bass Punch', min: 0.00, max: 3.00, step: 0.05, fmt: (v) => v.toFixed(2) + '×' },
    { key: 'midBoost',    label: 'Mid Presence', min: 0.00, max: 3.00, step: 0.05, fmt: (v) => v.toFixed(2) + '×' },
    { key: 'highBoost',   label: 'Treble Sparkle', min: 0.00, max: 3.00, step: 0.05, fmt: (v) => v.toFixed(2) + '×' },
  ];

  dynEl.innerHTML = `
    <div class="sov-dyn-head">
      <div>
        <strong>⚡ Dynamics &amp; Motion Tuner</strong>
        <small>Live universal response for all ${ALL_PRESETS.length} visualizers &amp; EQs</small>
      </div>
      <button class="sov-dyn-close" id="btnSovDynClose" title="Close (D)">✕</button>
    </div>
    <div class="sov-dyn-presets" id="sovDynPresets">
      ${Object.entries(DYNAMICS_PRESETS).map(([k, p]) => `<button class="sov-chip" data-dpreset="${k}">${p.name}</button>`).join('')}
    </div>
    <div class="sov-dyn-toggles">
      <button class="sov-chip active" id="btnSovDrawerOrbs" title="Toggle Gemini Ambient Chromatic Orbs (O)">✦ Ambient Orbs <kbd class="sov-kbd">O</kbd></button>
    </div>
    <div class="sov-dyn-sliders" id="sovDynSliders">
      ${sliderDefs.map((s) => `
        <label class="sov-slider-row">
          <span class="sov-slider-meta"><span>${s.label}</span><strong data-val="${s.key}">${s.fmt(dynamicsTuner.params[s.key])}</strong></span>
          <input type="range" data-key="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" value="${dynamicsTuner.params[s.key]}" />
        </label>
      `).join('')}
    </div>
  `;
  document.body.appendChild(dynEl);

  function syncDynUI() {
    for (const s of sliderDefs) {
      const inp = dynEl.querySelector(`input[data-key="${s.key}"]`);
      const out = dynEl.querySelector(`strong[data-val="${s.key}"]`);
      if (inp) inp.value = dynamicsTuner.params[s.key];
      if (out) out.textContent = s.fmt(dynamicsTuner.params[s.key]);
    }
    const dOrb = document.getElementById('btnSovDrawerOrbs');
    if (dOrb) dOrb.classList.toggle('active', ambientBackdrop.enabled);
  }

  function toggleDynamics() {
    const isHidden = dynEl.classList.toggle('hidden');
    const btn = document.getElementById('btnSovDynamics');
    if (btn) btn.classList.toggle('active', !isHidden);
    if (!isHidden) syncDynUI();
  }

  dynEl.querySelector('#btnSovDrawerOrbs')?.addEventListener('click', () => {
    ambientBackdrop.enabled = !ambientBackdrop.enabled;
    document.getElementById('btnSovOrbs')?.classList.toggle('active', ambientBackdrop.enabled);
    document.getElementById('btnSovDrawerOrbs')?.classList.toggle('active', ambientBackdrop.enabled);
  });
  dynEl.querySelector('#btnSovDynClose')?.addEventListener('click', toggleDynamics);
  dynEl.querySelector('#sovDynPresets')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dpreset]');
    if (!btn) return;
    dynamicsTuner.applyPreset(btn.dataset.dpreset);
    syncDynUI();
  });
  dynEl.querySelector('#sovDynSliders')?.addEventListener('input', (e) => {
    const inp = e.target.closest('input[data-key]');
    if (!inp) return;
    const key = inp.dataset.key;
    dynamicsTuner.setParam(key, parseFloat(inp.value));
    const def = sliderDefs.find((x) => x.key === key);
    const out = dynEl.querySelector(`strong[data-val="${key}"]`);
    if (def && out) out.textContent = def.fmt(dynamicsTuner.params[key]);
  });

  if (topRight) {
    const btnDyn = document.createElement('button');
    btnDyn.className = 'action-pill';
    btnDyn.id = 'btnSovDynamics';
    btnDyn.title = 'Tune Visualizer Sensitivity, Peaks, Motion Speed & Range (Shift+D)';
    btnDyn.innerHTML = '<span>⚡ Dynamics</span>';
    topRight.insertBefore(btnDyn, topRight.children[3] || null);
    btnDyn.addEventListener('click', toggleDynamics);
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      if (e.shiftKey && e.key.toLowerCase() === 'd' && !e.ctrlKey && !e.metaKey && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        toggleDynamics();
      }
    });
  }

  return { openPalette, closePalette, syncAmbientPalette, toggleDynamics };
}
