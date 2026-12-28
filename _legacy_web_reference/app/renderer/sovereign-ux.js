// Sonora — Spotlight Quick-Jump Palette, Ambient Backdrop & Universal Dynamics Drawer
//  1. Spotlight Quick-Jump ('/' when gallery closed, or Ctrl+K via app.js)
//  2. Ambient Chromatic Orbs backdrop ('O')
//  3. Universal Dynamics & Motion Tuning Drawer ('Shift+D')

import { dynamicsTuner, DYNAMICS_PRESETS } from './dynamics-tuner.js';
import { ambientBackdrop } from './ambient-backdrop.js';
import { PRESETS, WORLD_3D_PRESETS } from './presets.js';
import { matchesPresetCategory } from './gallery-taxonomy.js';
import { PRESET_SEARCH_ALIASES, dedupeAndRankUpgrades } from './catalog-tiers.js';

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function initSovereignUX(applyPresetById, getCurrentPresetId, opts = {}) {
  const ALL_PRESETS = [...WORLD_3D_PRESETS, ...PRESETS];

  // 1. Inject Spotlight Command Palette into DOM
  const paletteEl = document.createElement('div');
  paletteEl.id = 'sovereignPalette';
  paletteEl.className = 'sov-palette hidden';
  paletteEl.innerHTML = `
    <div class="sov-backdrop" data-close="1"></div>
    <div class="sov-modal" role="dialog" aria-label="Sonora Spotlight Command Palette">
      <div class="sov-search-row">
        <span class="sov-search-icon">⌘</span>
        <input id="sovSearchInput" type="text" placeholder="Search studio visuals, hardware decks &amp; 3D HDR worlds…" autocomplete="off" spellcheck="false" />
        <kbd class="sov-kbd">ESC</kbd>
      </div>
      <div class="sov-chips" id="sovChips"></div>
      <div class="sov-results" id="sovResults"></div>
      <div class="sov-footer">
        <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
        <span><kbd>Enter</kbd> Launch</span>
        <span id="sovCount" class="sov-count">Studio Catalog Ready</span>
      </div>
    </div>
  `;
  document.body.appendChild(paletteEl);

  const stageWrap = document.getElementById('stageWrap') || document.body;

  const input = document.getElementById('sovSearchInput');
  const resultsEl = document.getElementById('sovResults');
  const chipsEl = document.getElementById('sovChips');
  const countEl = document.getElementById('sovCount');

  const featuredCats = [
    'All', 'Cinema 3D Showcase', '3D Worlds', 'Hardware Decks',
    'Optical Matrix & Diffuser Light', 'Spectrometers & Lab Instruments',
    'Mastering Equalizers', 'Car Audio & EQs', 'Mastering',
  ];

  let activeCat = 'All';
  let filtered = ALL_PRESETS;
  let selIdx = 0;

  function renderChips() {
    chipsEl.innerHTML = featuredCats.map((c) => {
      const safeCat = escHtml(c);
      return `<button type="button" class="sov-chip${c === activeCat ? ' active' : ''}" data-cat="${safeCat}">${safeCat}</button>`;
    }).join('');
  }

  function renderResults() {
    const pool = ALL_PRESETS;
    const rawQuery = (input.value || '').trim();
    const tokens = rawQuery.toLowerCase().split(/\s+/).filter(Boolean);
    const matched = pool.filter((p) => {
      if (!matchesPresetCategory(p, activeCat)) return false;
      if (!tokens.length) return true;
      const alias = PRESET_SEARCH_ALIASES[p.id] || '';
      const hay = `${p.name} ${p.category} ${p.tag || ''} ${p.id} ${p.engineBadge || ''} ${alias}`.toLowerCase();
      return tokens.every((tk) => hay.includes(tk));
    });
    filtered = dedupeAndRankUpgrades(matched, { includeArchive: false, query: rawQuery });
    if (selIdx >= filtered.length) selIdx = Math.max(0, filtered.length - 1);
    countEl.textContent = `${filtered.length} / ${pool.length} Studio Visuals`;

    const slice = filtered.slice(0, 80);
    resultsEl.innerHTML = slice.map((p, i) => `
      <button type="button" class="sov-item${i === selIdx ? ' selected' : ''}" data-id="${escHtml(p.id)}" data-idx="${i}">
        <span class="sov-dot" style="background:${escHtml(p.accent || '#dda050')}"></span>
        <span class="sov-item-main">
          <strong>${escHtml(p.name)}</strong>
          <small>${escHtml(p.tag || '')}</small>
        </span>
        <span class="sov-cat-badge">${escHtml(p.engineBadge || p.category)}</span>
      </button>
    `).join('') || '<div class="sov-empty">No matching visuals found.</div>';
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

  const isTextEditing = () => {
    const ae = document.activeElement;
    const tag = ae?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      || Boolean(ae?.isContentEditable || ae?.getAttribute?.('contenteditable') === '' || ae?.getAttribute?.('contenteditable') === 'true');
  };
  const isModalBlocking = () => Boolean(
    document.getElementById('nameOverlay')?.classList.contains('open')
    || document.getElementById('cmdOverlay')?.classList.contains('open')
    || document.getElementById('sourceModal')?.classList.contains('open')
    || document.getElementById('help')?.classList.contains('open'),
  );

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || isTextEditing() || isModalBlocking()) return;
    if (e.key === '/' && !e.shiftKey) {
      const gal = document.getElementById('gallery');
      if (!gal || !gal.classList.contains('open')) {
        e.preventDefault();
        openPalette();
      }
    }
  });

  // 2. Studio Room & Stage Atmosphere Surface (AudioMotion backdrop + optional 3D stage orb overlay)
  const ambCanvas = document.createElement('canvas');
  ambCanvas.id = 'sovAmbientCanvas';
  ambCanvas.className = 'stage-layer sov-ambient-layer';
  ambCanvas.style.pointerEvents = 'none';
  ambCanvas.setAttribute('aria-hidden', 'true');
  stageWrap.insertBefore(ambCanvas, stageWrap.firstChild);
  const ambCtx = ambCanvas.getContext('2d');
  ambientBackdrop.attachCanvas?.(ambCanvas);
  const stage3DEl = document.getElementById('stageGLWrap');
  const stageCinemaEl = document.getElementById('stageCinemaWrap');
  let ambW = 1, ambH = 1, ambLast = performance.now(), ambRaf = 0;
  let onLightingChangeCb = null;
  let cinemaOrbsOptIn = false;

  function isStageVisible(el) {
    return !!el && !el.classList.contains('hidden-layer');
  }

  function isCinemaVisible() {
    return isStageVisible(stageCinemaEl);
  }

  function isGpuVisible() {
    return isStageVisible(stage3DEl) || isCinemaVisible();
  }

  function areOrbsActiveNow() {
    if (!ambientBackdrop.enabled || ambientBackdrop.suspended) return false;
    if (isCinemaVisible() && !cinemaOrbsOptIn) return false;
    return true;
  }

  function stopAmbRaf() {
    if (ambRaf) {
      cancelAnimationFrame(ambRaf);
      ambRaf = 0;
    }
  }

  function paintStaticStudioRoom() {
    if (ambientBackdrop.suspended) {
      ambCanvas.style.visibility = 'hidden';
      ambCanvas.style.zIndex = '';
      return;
    }
    const gpuVisible = isGpuVisible();
    if (!gpuVisible) {
      ambCanvas.style.visibility = 'visible';
      ambCanvas.style.zIndex = '';
      ambientBackdrop.render(ambCtx, ambW, ambH, 0.14, 0.016);
    } else {
      ambCanvas.style.visibility = 'hidden';
      ambCanvas.style.zIndex = '';
      ambCtx.clearRect(0, 0, ambW, ambH);
    }
  }

  function resizeAmb() {
    const r = stageWrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ambW = Math.max(1, Math.floor(r.width));
    ambH = Math.max(1, Math.floor(r.height));
    ambCanvas.width = Math.floor(ambW * dpr);
    ambCanvas.height = Math.floor(ambH * dpr);
    ambCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (ambientBackdrop.suspended) {
      ambCanvas.style.visibility = 'hidden';
      return;
    }
    if (!areOrbsActiveNow()) paintStaticStudioRoom();
  }
  resizeAmb();
  window.addEventListener('resize', resizeAmb);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resizeAmb).observe(stageWrap);
  }

  function tickAmb(now) {
    ambRaf = 0;
    if (ambientBackdrop.suspended) {
      ambCanvas.style.visibility = 'hidden';
      return;
    }
    const gpuVisible = isGpuVisible();
    const orbsOn = areOrbsActiveNow();
    const needsLoop = orbsOn || (!gpuVisible && (ambientBackdrop.lightingRig === 'cinema' || ambientBackdrop.lightingRig === 'neon'));
    if (!needsLoop) {
      paintStaticStudioRoom();
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - ambLast) / 1000));
    ambLast = now;
    if (!document.hidden) {
      const e = Math.max(0.12, dynamicsTuner.liveEnergy);
      const scaledDt = dt * dynamicsTuner.params.motionSpeed;
      if (!gpuVisible) {
        ambCanvas.style.visibility = 'visible';
        ambCanvas.style.zIndex = '';
        ambientBackdrop.render(ambCtx, ambW, ambH, e, scaledDt);
      } else if (orbsOn) {
        ambCanvas.style.visibility = 'visible';
        ambCanvas.style.zIndex = '4';
        ambCtx.clearRect(0, 0, ambW, ambH);
        ambientBackdrop.renderOverlay(ambCtx, ambW, ambH, e, scaledDt, { drawRig: false, drawOrbs: true });
      } else {
        ambCanvas.style.visibility = 'hidden';
        ambCanvas.style.zIndex = '';
        ambCtx.clearRect(0, 0, ambW, ambH);
      }
    }
    ambRaf = requestAnimationFrame(tickAmb);
  }

  function ensureAmbLoop() {
    if (ambientBackdrop.suspended) {
      stopAmbRaf();
      ambCanvas.style.visibility = 'hidden';
      return;
    }
    const gpuVisible = isGpuVisible();
    const orbsOn = areOrbsActiveNow();
    const needsLoop = orbsOn || (!gpuVisible && (ambientBackdrop.lightingRig === 'cinema' || ambientBackdrop.lightingRig === 'neon'));
    if (needsLoop) {
      ambCanvas.style.visibility = 'visible';
      if (!ambRaf) {
        ambLast = performance.now();
        ambRaf = requestAnimationFrame(tickAmb);
      }
    } else {
      stopAmbRaf();
      paintStaticStudioRoom();
    }
  }

  ambientBackdrop.onSuspendChange?.((suspended) => {
    if (suspended) {
      stopAmbRaf();
      ambCanvas.style.visibility = 'hidden';
    } else {
      ensureAmbLoop();
    }
  });

  function setAmbientOrbs(on) {
    const next = Boolean(on);
    ambientBackdrop.enabled = next;
    if (isCinemaVisible()) {
      cinemaOrbsOptIn = next;
    } else if (!next) {
      cinemaOrbsOptIn = false;
    }
    if (next && ambientBackdrop.suspended) {
      ambientBackdrop.setSuspended?.(false);
    }
    const active = areOrbsActiveNow();
    document.getElementById('btnSovDrawerOrbs')?.classList.toggle('active', active);
    const chk = document.getElementById('chkAmbientOrbs');
    if (chk) chk.checked = active;
    const chkVis = document.getElementById('chkVisStageOrbs');
    if (chkVis) chkVis.checked = active;
    ensureAmbLoop();
  }

  function syncTheme(isLight, themeId) {
    ambientBackdrop.setTheme(isLight, themeId);
    ensureAmbLoop();
    if (!ambRaf) paintStaticStudioRoom();
  }

  function syncStageLighting() {
    dynEl.querySelectorAll('[data-lrig]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lrig === ambientBackdrop.lightingRig);
    });
    ensureAmbLoop();
    if (!ambRaf) paintStaticStudioRoom();
  }

  function syncAmbientPalette(presetId) {
    const p = ALL_PRESETS.find((x) => x.id === presetId);
    if (p) {
      // Auto-suppress Ambient Chromatic Orbs by default whenever entering a Cinema 3D HDR scene
      if (p.engine === 'cinema3d' || p.tier === 'cinema3d') {
        cinemaOrbsOptIn = false;
      }
      ambientBackdrop.setPalette(p.palette, p.accent);
      if (!areOrbsActiveNow()) {
        ambientBackdrop.snapPalette({ palette: p.palette, accent: p.accent }, 0.14);
      }
    }
    const active = areOrbsActiveNow();
    document.getElementById('btnSovDrawerOrbs')?.classList.toggle('active', active);
    const chk = document.getElementById('chkAmbientOrbs');
    if (chk) chk.checked = active;
    const chkVis = document.getElementById('chkVisStageOrbs');
    if (chkVis) chkVis.checked = active;
    ensureAmbLoop();
    if (!ambRaf) paintStaticStudioRoom();
  }
  if (getCurrentPresetId) syncAmbientPalette(getCurrentPresetId());
  ensureAmbLoop();

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || isTextEditing() || isModalBlocking()) return;
    if (!paletteEl.classList.contains('hidden')) return;
    if (e.key.toLowerCase() === 'o') {
      setAmbientOrbs(!areOrbsActiveNow());
    }
  });

  // 3. Universal Dynamics & Stage Lighting Drawer (toggle via 'Shift+D' or Settings Drawer)
  const dynEl = document.createElement('aside');
  dynEl.id = 'sovDynamicsDrawer';
  dynEl.className = 'sov-dyn-drawer hidden';
  dynEl.setAttribute('aria-label', 'Universal Visualizer Dynamics & Stage Lighting Tuner');

  const sliderDefs = [
    { key: 'sensitivity', label: 'Sensitivity (Gain)', min: 0.25, max: 4.0, step: 0.05, fmt: (v) => v.toFixed(2) + '×' },
    { key: 'gamma',       label: 'Peak Lift', min: 0.40, max: 1.80, step: 0.02, fmt: (v) => v.toFixed(2) },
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
        <strong>Dynamics &amp; Stage Lighting</strong>
        <small>Response &amp; illumination across all ${ALL_PRESETS.length} visuals</small>
      </div>
      <button type="button" class="sov-dyn-close" id="btnSovDynClose" title="Close" aria-label="Close dynamics tuner">✕</button>
    </div>
    <div class="sov-dyn-presets" id="sovDynPresets">
      ${Object.entries(DYNAMICS_PRESETS).map(([k, p]) => `<button type="button" class="sov-chip" data-dpreset="${escHtml(k)}">${escHtml(p.name)}</button>`).join('')}
    </div>
    <div class="sov-dyn-toggles" id="sovLightRigBar">
      <button type="button" class="sov-chip" data-lrig="studio" title="Balanced Studio Desk Key-Light">Studio Rig</button>
      <button type="button" class="sov-chip" data-lrig="cinema" title="Overhead Anamorphic Volumetric Key-Light">Cinema Beam</button>
      <button type="button" class="sov-chip" data-lrig="neon" title="Dual Complementary Edge Rim Washes">Dual Rim</button>
      <button type="button" class="sov-chip" data-lrig="blackout" title="Deep Mastering Blackout Reference">Blackout</button>
      <button type="button" class="sov-chip" id="btnSovDrawerOrbs" title="Toggle Ambient Orbs (O)">Ambient Orbs <kbd class="sov-kbd">O</kbd></button>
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
    syncStageLighting();
  }

  function toggleDynamics() {
    const isHidden = dynEl.classList.toggle('hidden');
    if (!isHidden) syncDynUI();
  }

  dynEl.querySelector('#btnSovDrawerOrbs')?.addEventListener('click', () => {
    setAmbientOrbs(!ambientBackdrop.enabled);
  });
  dynEl.querySelector('#sovLightRigBar')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-lrig]');
    if (!btn) return;
    ambientBackdrop.setStageLighting({ rig: btn.dataset.lrig });
    syncStageLighting();
    if (onLightingChangeCb) onLightingChangeCb({ rig: btn.dataset.lrig });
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

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !e.shiftKey || isTextEditing() || isModalBlocking()) return;
    if (!paletteEl.classList.contains('hidden')) return;
    if (e.key.toLowerCase() === 'l') {
      toggleDynamics();
    }
  });

  function togglePalette() {
    if (paletteEl.classList.contains('hidden')) openPalette();
    else closePalette();
  }

  function setOnLightingChange(fn) {
    onLightingChangeCb = fn;
  }

  return {
    openPalette,
    closePalette,
    togglePalette,
    syncAmbientPalette,
    syncTheme,
    syncStageLighting,
    setOnLightingChange,
    toggleDynamics,
    setAmbientOrbs,
  };
}
