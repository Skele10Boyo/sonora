// Sonora — Multi-Mode Directory Experience Engine
// Implements all 5 curated visual directory concepts backed by Sonora's 4-tier catalog
// and live HiDPI procedural thumbnail renderer:
//   1. Visual Constellation Atlas (`constellation`)
//   2. Cinema Spotlight & Cover-Flow Vault (`cinema`)
//   3. Command Palette & Live Split-Deck (`splitdeck`)
//   4. Tactile Studio Mood Dial & Vibe Pad (`mooddial`)
//   5. Editorial Contact Sheet & Floating Jump Bar (`editorial`)

import { GALLERY_REALMS, getRealmForCategory } from './gallery-taxonomy.js';
import {
  DIRECTORY_MODES,
  CONSTELLATION_NEBULAE,
  CINEMA_SHELVES,
  EDITORIAL_LENSES,
  SPLIT_DECK_TIER_CHIPS,
  COLOR_MOOD_SWATCHES,
  MOOD_DIAL_STOPS,
  buildDirectoryIndex,
  computeConstellationNodes,
  getCinemaShelfPresets,
  filterSplitDeckPresets,
  findSimilarVibes,
  scoreVibePadMatches,
  buildEditorialChapters,
} from './directory-modes-data.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function tierBadgeHtml(meta) {
  const tier = meta?.tier || 'archive';
  const label = meta?.engineBadge || 'CLASSIC 2D';
  return `<span class="tier-corner-tag tier-${esc(tier)}" aria-hidden="true">${esc(label)}</span>`;
}

const CONSTELLATION_MOODS = [
  { id: 'all', label: 'All Active' },
  { id: 'studio', label: 'Studio 3D & 5K' },
  { id: 'hardware', label: 'Hardware Decks' },
  { id: 'warm', label: 'Warm Analog' },
  { id: 'kinetic3d', label: 'Kinetic 3D' },
  { id: 'lab', label: 'Precision Lab' },
  { id: 'mastering', label: 'Mastering DSP' },
];

export function createDirectoryModesController(ctx) {
  let indexCache = null;
  let lastPresetsRef = null;

  const ui = {
    // Concept 1: Constellation
    constellationMood: 'all',
    constellationQuery: '',
    constellationFocusedNebula: null,
    constellationSelectedId: null,

    // Concept 2: Cinema Vault
    cinemaShelf: 'studio',
    cinemaQuery: '',
    cinemaIndex: 0,

    // Concept 3: Command Split-Deck
    splitQuery: '',
    splitTier: 'studio',
    splitVibe: 'all',
    splitColor: 'all',
    splitSelectedId: null,
    splitLimit: 100,

    // Concept 4: Mood Dial & XY Vibe Pad
    dialRealm: 'all',
    vibeX: 0.62,
    vibeY: 0.42,
    vibeShufflePage: 0,

    // Concept 5: Editorial Contact Sheet
    editorialLens: 'studio',
    editorialQuery: '',
    editorialJumpOpen: false,
    editorialFocusSuite: null,
    editorialArchiveCollapsed: true,
  };

  function getIndex() {
    const presets = ctx.getAllPresets();
    if (!indexCache || lastPresetsRef !== presets) {
      indexCache = buildDirectoryIndex(presets);
      lastPresetsRef = presets;
    }
    return indexCache;
  }

  function isArchiveOn() {
    return Boolean(ctx.getShowArchive?.());
  }

  function isFav(id) {
    return ctx.getFavorites().includes(id);
  }

  function buildTopChromeControls(activeMode, { hideArchiveBtn = false } = {}) {
    const { archiveCount } = getIndex();
    const archOn = isArchiveOn();
    const opts = DIRECTORY_MODES.map((m) => (
      `<option value="${m.id}" ${m.id === activeMode ? 'selected' : ''}>${esc(m.shortName)}</option>`
    )).join('');
    const archiveToggleHtml = hideArchiveBtn ? '' : `
      <button type="button"
        class="dm-archive-toggle ${archOn ? 'active' : ''}"
        data-dm-archive-toggle
        aria-pressed="${archOn ? 'true' : 'false'}"
        title="${archOn ? 'Hide Classic 2D Archive from browsing and search' : 'Opt in to browse legacy Classic 2D Archive visuals'}">
        Classic 2D Archive (${archiveCount})
      </button>
    `;
    return `
      <div class="dm-chrome-actions">
        ${archiveToggleHtml}
        <select class="dm-mode-select" data-dm-mode-select aria-label="Switch directory style" title="Switch directory layout">
          ${opts}
        </select>
        <button type="button" class="dm-close-btn" data-dm-close aria-label="Close visuals directory" title="Close (Esc)">×</button>
      </div>
    `;
  }

  function bindChromeControls(root) {
    root.querySelectorAll('[data-dm-archive-toggle]').forEach((btn) => {
      btn.onclick = () => {
        const next = !isArchiveOn();
        ctx.setShowArchive?.(next);
        if (!next) {
          if (ui.cinemaShelf === 'archive') ui.cinemaShelf = 'studio';
          if (ui.splitTier === 'archive') ui.splitTier = 'studio';
          if (ui.editorialLens === 'archive') ui.editorialLens = 'studio';
        }
        render();
      };
    });
    root.querySelectorAll('[data-dm-mode-select]').forEach((sel) => {
      sel.onchange = () => {
        ctx.setDirectoryMode(sel.value);
      };
    });
    root.querySelectorAll('[data-dm-close]').forEach((closeBtn) => {
      closeBtn.onclick = () => ctx.onClose();
    });
  }

  function focusCategory(category) {
    if (!category || category === 'Directory' || category === 'All') return;
    const realm = getRealmForCategory(category);
    const realmId = realm ? realm.id : null;

    if (realmId) {
      const neb = CONSTELLATION_NEBULAE.find((n) => n.realmIds.includes(realmId));
      if (neb) ui.constellationFocusedNebula = neb.id;
    }

    if (category === 'Cinema 3D Showcase') {
      ui.cinemaShelf = 'studio';
      ui.cinemaIndex = 0;
      ui.editorialLens = 'studio';
      ui.editorialFocusSuite = 'Cinema 3D Flagships';
      return;
    }

    if (realmId === 'hifi' || realmId === 'audio-eng' || category === 'Spectrometers & Lab Instruments') {
      ui.cinemaShelf = 'hardware';
      ui.cinemaIndex = 0;
      ui.editorialLens = 'hardware';
      ui.editorialFocusSuite = category === 'Hardware Decks' ? 'Reference Hardware Decks' : category;
      return;
    }

    if (realmId === 'worlds3d' || realmId === 'featured') {
      ui.cinemaShelf = 'studio';
      ui.cinemaIndex = 0;
      ui.editorialLens = 'studio';
      ui.editorialFocusSuite = category;
      return;
    }

    if (category !== 'Favorites' && category !== 'Recent') {
      ui.splitQuery = '';
    }
  }

  function render() {
    const mode = ctx.getDirectoryMode();
    const host = ctx.hostEl;
    if (!host) return;
    host.dataset.mode = mode;
    ctx.resetThumbnails();

    if (mode === 'constellation') renderConstellation(host);
    else if (mode === 'cinema') renderCinema(host);
    else if (mode === 'splitdeck') renderSplitDeck(host);
    else if (mode === 'mooddial') renderMoodDial(host);
    else renderEditorial(host);

    requestAnimationFrame(() => {
      ctx.prioritizeThumbnails(host);
    });
  }

  /* ============================================================================
     CONCEPT 1: VISUAL CONSTELLATION ATLAS
     ============================================================================ */
  function renderConstellation(host) {
    const { items, byId } = getIndex();
    const includeArchive = isArchiveOn();
    const layout = computeConstellationNodes(items, {
      moodFilter: ui.constellationMood,
      query: ui.constellationQuery,
      focusedNebulaId: ui.constellationFocusedNebula,
      includeArchive,
    });

    const activePoolCount = includeArchive ? items.length : items.filter((m) => !m.isArchived).length;
    let selectedMeta = ui.constellationSelectedId ? byId.get(ui.constellationSelectedId) : null;
    if (!selectedMeta || !layout.nodes.some((n) => n.meta.id === selectedMeta.id)) {
      selectedMeta = layout.nodes[0]?.meta || byId.get(ctx.getActivePresetId()) || items[0];
      ui.constellationSelectedId = selectedMeta?.id || null;
    }

    const activeNode = layout.nodes.find((n) => n.meta.id === selectedMeta?.id) || layout.nodes[0] || null;
    const focusedNeb = ui.constellationFocusedNebula
      ? CONSTELLATION_NEBULAE.find((n) => n.id === ui.constellationFocusedNebula)
      : null;

    const cardOnLeft = activeNode ? activeNode.x > 0.52 : false;

    const ringsSvg = layout.nebulae.map((neb) => {
      const cx = focusedNeb ? 500 : neb.cx * 1000;
      const cy = focusedNeb ? 300 : neb.cy * 600;
      const rx1 = focusedNeb ? 160 : 82;
      const ry1 = focusedNeb ? 114 : 71;
      const rx2 = focusedNeb ? 275 : 112;
      const ry2 = focusedNeb ? 180 : 95;
      const rx3 = focusedNeb ? 390 : 138;
      const ry3 = focusedNeb ? 242 : 115;
      return `
        <g class="dm-nebula-svg" style="--neb-accent:${neb.accent}">
          <ellipse cx="${cx}" cy="${cy}" rx="${rx2}" ry="${ry2}" fill="url(#nebGlow_${neb.id})" opacity="0.34"/>
          <ellipse cx="${cx}" cy="${cy}" rx="${rx1}" ry="${ry1}" fill="none" stroke="${neb.accent}" stroke-opacity="0.28" stroke-width="1"/>
          <ellipse cx="${cx}" cy="${cy}" rx="${rx2}" ry="${ry2}" fill="none" stroke="${neb.accent}" stroke-opacity="0.18" stroke-width="1" stroke-dasharray="3 5"/>
          <ellipse cx="${cx}" cy="${cy}" rx="${rx3}" ry="${ry3}" fill="none" stroke="${neb.accent}" stroke-opacity="0.09" stroke-width="1"/>
        </g>
      `;
    }).join('');

    const defsSvg = CONSTELLATION_NEBULAE.map((neb) => `
      <radialGradient id="nebGlow_${neb.id}" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="${neb.accent}" stop-opacity="0.65"/>
        <stop offset="55%" stop-color="${neb.accent}" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="${neb.accent}" stop-opacity="0"/>
      </radialGradient>
    `).join('');

    const tetherSvg = activeNode
      ? `<line x1="${(activeNode.x * 1000).toFixed(1)}" y1="${(activeNode.y * 600).toFixed(1)}" x2="${cardOnLeft ? 280 : 720}" y2="300" stroke="${activeNode.meta.accent}" stroke-opacity="0.45" stroke-width="1.25" stroke-dasharray="4 4"/>`
      : '';

    const nebulaLabelsHtml = layout.nebulae.map((neb) => {
      const leftPct = focusedNeb ? 50 : neb.cx * 100;
      const topPct = focusedNeb ? 50 : neb.cy * 100;
      const count = focusedNeb ? layout.totalMatched : neb.count;
      return `
        <button type="button" class="dm-nebula-label ${focusedNeb ? 'zoomed' : ''}" data-nebula="${neb.id}" style="left:${leftPct}%;top:${topPct}%;--neb-accent:${neb.accent}" aria-label="${esc(neb.name)} (${count} visuals)">
          <span class="dm-nebula-name">${esc(neb.name)}</span>
          <span class="dm-nebula-tone">${esc(neb.tone)} · ${count}</span>
        </button>
      `;
    }).join('');

    const starsHtml = layout.nodes.map((node) => {
      const isSel = selectedMeta && node.meta.id === selectedMeta.id;
      const isAct = node.meta.id === ctx.getActivePresetId();
      return `
        <button type="button"
          class="dm-star-node ${isSel ? 'selected' : ''} ${isAct ? 'playing' : ''}"
          data-star-id="${esc(node.meta.id)}"
          style="left:${(node.x * 100).toFixed(2)}%;top:${(node.y * 100).toFixed(2)}%;--star-color:${node.meta.accent};--star-scale:${node.size}"
          title="${esc(node.meta.preset.name)} · ${esc(node.meta.engineBadge)}"
          aria-label="${esc(node.meta.preset.name)} — ${esc(node.meta.preset.category)}">
        </button>
      `;
    }).join('');

    const moodTabsHtml = CONSTELLATION_MOODS.map((m) => `
      <button type="button" class="dm-mood-tab ${ui.constellationMood === m.id ? 'active' : ''}" data-mood="${m.id}">${esc(m.label)}</button>
    `).join('<span class="dm-sep" aria-hidden="true">·</span>');

    host.innerHTML = `
      <div class="dm-root dm-constellation">
        <header class="dm-header dm-const-header">
          <div class="dm-const-brand">
            ${focusedNeb ? `<button type="button" class="dm-pill-btn" id="dmConstBack">← All Realms</button>` : ''}
            <h2 class="dm-title">${focusedNeb ? esc(focusedNeb.name) : 'Visual Constellation Atlas'}</h2>
            <span class="dm-count mono">${layout.totalMatched} visuals</span>
          </div>
          <div class="dm-search-wrap">
            <input type="search" id="dmConstSearch" class="dm-search-input" placeholder="Search ${activePoolCount} active visuals…" value="${esc(ui.constellationQuery)}" autocomplete="off" aria-label="Search visuals in constellation">
          </div>
          ${buildTopChromeControls('constellation')}
        </header>

        <div class="dm-const-canvas" id="dmConstCanvas">
          <svg class="dm-const-svg" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
            <defs>${defsSvg}</defs>
            ${ringsSvg}
            ${tetherSvg}
          </svg>
          ${nebulaLabelsHtml}
          ${starsHtml}

          ${selectedMeta ? `
            <aside class="dm-const-preview ${cardOnLeft ? 'pos-left' : 'pos-right'}" id="dmConstPreview" style="--card-accent:${selectedMeta.accent}">
              <div class="dm-const-preview-head">
                <div>
                  <div class="dm-const-preview-kicker">${esc(selectedMeta.preset.category)} · ${esc(selectedMeta.engineBadge)}</div>
                  <h3 class="dm-const-preview-name">${esc(selectedMeta.preset.name)}</h3>
                </div>
                <div style="display:inline-flex;gap:6px">
                  <button type="button" class="dm-fav-btn ${isFav(selectedMeta.id) ? 'fav' : ''}" id="dmConstFav" aria-label="Toggle favorite">${isFav(selectedMeta.id) ? '★' : '☆'}</button>
                  <button type="button" class="dm-fav-btn" id="dmConstDismiss" aria-label="Hide preview card" title="Hide preview">×</button>
                </div>
              </div>
              <div class="dm-const-thumb">
                <canvas width="448" height="252" id="dmConstPreviewCanvas"></canvas>
                ${tierBadgeHtml(selectedMeta)}
              </div>
              <p class="dm-const-preview-tag">${esc(selectedMeta.preset.tag)}</p>
              <div class="dm-const-preview-actions">
                <button type="button" class="dm-primary-btn" id="dmConstLoad">Load Visual</button>
                ${!focusedNeb ? `<button type="button" class="dm-ghost-btn" id="dmConstZoom">Explore ${esc(CONSTELLATION_NEBULAE.find((n) => n.id === selectedMeta.nebulaId)?.name || 'Realm')}</button>` : ''}
              </div>
            </aside>
          ` : `<div class="dm-empty-state">No visuals match that filter. Try clearing search or toggling Classic 2D Archive.</div>`}
        </div>

        <footer class="dm-const-footer">
          <nav class="dm-mood-bar" aria-label="Constellation mood filters">${moodTabsHtml}</nav>
        </footer>
      </div>
    `;

    bindChromeControls(host);

    if (selectedMeta) {
      const cvs = host.querySelector('#dmConstPreviewCanvas');
      if (cvs) ctx.enqueueThumbnail(cvs, selectedMeta.preset, ctx.isLightTheme());
    }
    requestAnimationFrame(() => ctx.prioritizeThumbnails(host));

    host.querySelector('#dmConstDismiss')?.addEventListener('click', () => {
      const card = host.querySelector('#dmConstPreview');
      if (card) card.style.display = 'none';
    });

    const searchInput = host.querySelector('#dmConstSearch');
    if (searchInput) {
      searchInput.oninput = () => {
        ui.constellationQuery = searchInput.value;
        renderConstellation(host);
        const nextInp = host.querySelector('#dmConstSearch');
        if (nextInp) {
          nextInp.focus();
          nextInp.setSelectionRange(nextInp.value.length, nextInp.value.length);
        }
      };
    }

    host.querySelector('#dmConstBack')?.addEventListener('click', () => {
      ui.constellationFocusedNebula = null;
      renderConstellation(host);
    });

    host.querySelectorAll('.dm-nebula-label').forEach((btn) => {
      btn.onclick = () => {
        const nid = btn.dataset.nebula;
        ui.constellationFocusedNebula = ui.constellationFocusedNebula === nid ? null : nid;
        renderConstellation(host);
      };
    });

    host.querySelectorAll('.dm-star-node').forEach((btn) => {
      btn.onclick = () => {
        ui.constellationSelectedId = btn.dataset.starId;
        renderConstellation(host);
      };
    });

    host.querySelectorAll('.dm-mood-tab').forEach((btn) => {
      btn.onclick = () => {
        ui.constellationMood = btn.dataset.mood || 'all';
        renderConstellation(host);
      };
    });

    host.querySelector('#dmConstLoad')?.addEventListener('click', (e) => {
      if (selectedMeta) ctx.onPickPreset(selectedMeta.preset, e, { allowArchived: selectedMeta.isArchived });
    });

    host.querySelector('#dmConstFav')?.addEventListener('click', () => {
      if (selectedMeta) {
        ctx.onToggleFavorite(selectedMeta.id);
        renderConstellation(host);
      }
    });

    host.querySelector('#dmConstZoom')?.addEventListener('click', () => {
      if (selectedMeta) {
        ui.constellationFocusedNebula = selectedMeta.nebulaId;
        renderConstellation(host);
      }
    });
  }

  /* ============================================================================
     CONCEPT 2: CINEMA SPOTLIGHT & COVER-FLOW VAULT
     ============================================================================ */
  function renderCinema(host) {
    const { items, archiveCount } = getIndex();
    const includeArchive = isArchiveOn();
    if (!includeArchive && ui.cinemaShelf === 'archive') {
      ui.cinemaShelf = 'studio';
      ui.cinemaIndex = 0;
    }

    const list = getCinemaShelfPresets(items, ui.cinemaShelf, ui.cinemaQuery, { includeArchive });
    const total = list.length;
    if (total > 0) {
      ui.cinemaIndex = ((ui.cinemaIndex % total) + total) % total;
    } else {
      ui.cinemaIndex = 0;
    }
    const current = list[ui.cinemaIndex] || null;

    const windowRadius = 4;
    const sleeves = [];
    if (total > 0) {
      const start = Math.max(0, ui.cinemaIndex - windowRadius);
      const end = Math.min(total - 1, ui.cinemaIndex + windowRadius);
      for (let i = start; i <= end; i++) {
        sleeves.push({ idx: i, offset: i - ui.cinemaIndex, meta: list[i] });
      }
    }

    const visibleShelves = CINEMA_SHELVES.filter((s) => !s.optIn || includeArchive);
    const tabsHtml = visibleShelves.map((s) => `
      <button type="button" class="dm-cinema-tab ${ui.cinemaShelf === s.id && !ui.cinemaQuery ? 'active' : ''}" data-shelf="${s.id}">
        ${esc(s.id === 'archive' ? `Classic 2D Archive (${archiveCount})` : s.name)}
      </button>
    `).join('');

    const sleevesHtml = sleeves.map(({ idx, offset, meta }) => {
      const abs = Math.abs(offset);
      const rot = offset === 0 ? 0 : (offset < 0 ? 28 : -28);
      const scale = offset === 0 ? 1.04 : Math.max(0.74, 0.92 - abs * 0.055);
      const opacity = offset === 0 ? 1 : Math.max(0.45, 0.92 - abs * 0.14);
      const z = 10 - abs;
      return `
        <button type="button"
          class="dm-cf-sleeve ${offset === 0 ? 'center' : ''}"
          data-cf-idx="${idx}"
          style="--cf-rot:${rot}deg;--cf-scale:${scale};--cf-opacity:${opacity};--cf-z:${z};--card-accent:${meta.accent}"
          aria-label="${esc(meta.preset.name)} — ${esc(meta.preset.category)}">
          <div class="dm-cf-canvas-wrap">
            <canvas width="384" height="216" data-cf-canvas="${esc(meta.id)}"></canvas>
            ${tierBadgeHtml(meta)}
          </div>
          <div class="dm-cf-caption">
            <span class="dm-cf-name">${esc(meta.preset.name)}</span>
            <span class="dm-cf-suite">${esc(meta.preset.category)}</span>
          </div>
        </button>
      `;
    }).join('');

    host.innerHTML = `
      <div class="dm-root dm-cinema">
        <header class="dm-header dm-cinema-header">
          <div class="dm-const-brand">
            <h2 class="dm-title">Cinema Spotlight</h2>
            <span class="dm-count mono">${total} visuals</span>
          </div>
          <div class="dm-search-wrap">
            <input type="search" id="dmCinemaSearch" class="dm-search-input" placeholder="Filter active vault…" value="${esc(ui.cinemaQuery)}" autocomplete="off" aria-label="Search visuals in Cinema Vault">
          </div>
          ${buildTopChromeControls('cinema')}
        </header>

        <section class="dm-cinema-stage" style="--stage-accent:${current ? current.accent : '#e5b96e'}">
          ${current ? `
            <div class="dm-cinema-hero-frame">
              <canvas width="640" height="360" id="dmCinemaHeroCanvas"></canvas>
              ${tierBadgeHtml(current)}
            </div>
            <div class="dm-cinema-overlay-bar">
              <div class="dm-cinema-info">
                <div class="dm-cinema-meta">${esc(current.preset.name)} <span aria-hidden="true">·</span> ${esc(current.preset.category)} <span aria-hidden="true">·</span> ${esc(current.engineBadge)}</div>
                <div class="dm-cinema-tag">${esc(current.preset.tag)}</div>
              </div>
              <div class="dm-cinema-controls">
                <button type="button" class="dm-ghost-btn" id="dmCinemaPrev" aria-label="Previous visual">Prev</button>
                <button type="button" class="dm-ghost-btn" id="dmCinemaNext" aria-label="Next visual">Next</button>
                <button type="button" class="dm-fav-btn ${isFav(current.id) ? 'fav' : ''}" id="dmCinemaFav" aria-label="Toggle favorite">${isFav(current.id) ? '★' : '☆'}</button>
                <button type="button" class="dm-gold-btn" id="dmCinemaLoad">Load Visual</button>
              </div>
            </div>
          ` : `<div class="dm-empty-state">No visuals match "${esc(ui.cinemaQuery)}".</div>`}
        </section>

        <nav class="dm-cinema-tabs" aria-label="Vault shelves">${tabsHtml}</nav>

        <section class="dm-coverflow-track" id="dmCoverflowTrack" aria-label="Cover-Flow carousel">
          ${sleevesHtml}
        </section>
      </div>
    `;

    bindChromeControls(host);

    if (current) {
      const heroCvs = host.querySelector('#dmCinemaHeroCanvas');
      if (heroCvs) ctx.enqueueThumbnail(heroCvs, current.preset, ctx.isLightTheme());
    }
    sleeves.forEach(({ meta }) => {
      const cvs = host.querySelector(`[data-cf-canvas="${CSS.escape(meta.id)}"]`);
      if (cvs) ctx.enqueueThumbnail(cvs, meta.preset, ctx.isLightTheme());
    });
    requestAnimationFrame(() => ctx.prioritizeThumbnails(host));

    const searchInput = host.querySelector('#dmCinemaSearch');
    if (searchInput) {
      searchInput.oninput = () => {
        ui.cinemaQuery = searchInput.value;
        ui.cinemaIndex = 0;
        renderCinema(host);
        const nextInp = host.querySelector('#dmCinemaSearch');
        if (nextInp) {
          nextInp.focus();
          nextInp.setSelectionRange(nextInp.value.length, nextInp.value.length);
        }
      };
    }

    host.querySelectorAll('.dm-cinema-tab').forEach((btn) => {
      btn.onclick = () => {
        ui.cinemaShelf = btn.dataset.shelf || 'studio';
        ui.cinemaQuery = '';
        ui.cinemaIndex = 0;
        renderCinema(host);
      };
    });

    host.querySelector('#dmCinemaPrev')?.addEventListener('click', () => {
      if (total > 0) {
        ui.cinemaIndex = (ui.cinemaIndex - 1 + total) % total;
        renderCinema(host);
      }
    });

    host.querySelector('#dmCinemaNext')?.addEventListener('click', () => {
      if (total > 0) {
        ui.cinemaIndex = (ui.cinemaIndex + 1) % total;
        renderCinema(host);
      }
    });

    host.querySelector('#dmCinemaLoad')?.addEventListener('click', (e) => {
      if (current) ctx.onPickPreset(current.preset, e, { allowArchived: current.isArchived });
    });

    host.querySelector('#dmCinemaFav')?.addEventListener('click', () => {
      if (current) {
        ctx.onToggleFavorite(current.id);
        renderCinema(host);
      }
    });

    host.querySelectorAll('.dm-cf-sleeve').forEach((btn) => {
      btn.onclick = (e) => {
        const idx = Number(btn.dataset.cfIdx);
        if (idx === ui.cinemaIndex && current) {
          ctx.onPickPreset(current.preset, e, { allowArchived: current.isArchived });
        } else {
          ui.cinemaIndex = idx;
          renderCinema(host);
        }
      };
    });

    const cfTrack = host.querySelector('#dmCoverflowTrack');
    if (cfTrack) {
      cfTrack.addEventListener('wheel', (e) => {
        if (total <= 1) return;
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (Math.abs(delta) < 12) return;
        e.preventDefault();
        ui.cinemaIndex = (ui.cinemaIndex + (delta > 0 ? 1 : -1) + total) % total;
        renderCinema(host);
      }, { passive: false });
    }
  }

  /* ============================================================================
     CONCEPT 3: COMMAND PALETTE & LIVE SPLIT-DECK
     ============================================================================ */
  function renderSplitDeck(host) {
    const { items, byId, archiveCount } = getIndex();
    const includeArchive = isArchiveOn();
    const effectiveArchive = includeArchive || ui.splitTier === 'archive';

    const filtered = filterSplitDeckPresets(items, {
      query: ui.splitQuery,
      tier: ui.splitTier,
      vibe: ui.splitVibe,
      colorFamily: ui.splitColor,
      includeArchive: effectiveArchive,
    });

    let selected = ui.splitSelectedId ? byId.get(ui.splitSelectedId) : null;
    if (!selected || !filtered.some((m) => m.id === selected.id)) {
      selected = filtered[0] || null;
      ui.splitSelectedId = selected?.id || null;
    }

    const visibleList = filtered.slice(0, ui.splitLimit);
    const similar = selected ? findSimilarVibes(selected, items, 4, { includeArchive: effectiveArchive }) : [];

    const tierChipsHtml = SPLIT_DECK_TIER_CHIPS.map((chip) => {
      const label = chip.id === 'archive' ? `+ Classic Archive (${archiveCount})` : chip.label;
      return `<button type="button" class="dm-seg-btn ${ui.splitTier === chip.id ? 'active' : ''}" data-tier="${chip.id}">${esc(label)}</button>`;
    }).join('');

    const swatchHtml = COLOR_MOOD_SWATCHES.map((s) => `
      <button type="button"
        class="dm-swatch ${ui.splitColor === s.id ? 'active' : ''}"
        data-color="${s.id}"
        style="--sw-hex:${s.hex}"
        title="${esc(s.label)}"
        aria-label="Filter by ${esc(s.label)}"
        aria-pressed="${ui.splitColor === s.id ? 'true' : 'false'}"></button>
    `).join('');

    const rowsHtml = visibleList.map((m) => {
      const isSel = selected && m.id === selected.id;
      return `
        <button type="button" class="dm-split-row ${isSel ? 'selected' : ''}" data-split-id="${esc(m.id)}" style="--card-accent:${m.accent}">
          <div class="dm-split-thumb">
            <canvas width="192" height="108" data-split-canvas="${esc(m.id)}"></canvas>
          </div>
          <div class="dm-split-row-info">
            <div class="dm-split-row-name">${esc(m.preset.name)}</div>
            <div class="dm-split-row-sub">${esc(m.preset.category)} · ${esc(m.engineBadge)}</div>
          </div>
          ${isFav(m.id) ? '<span class="dm-row-star" aria-label="Favorited">★</span>' : ''}
        </button>
      `;
    }).join('');

    const similarHtml = similar.map((m) => `
      <button type="button" class="dm-sim-card" data-sim-id="${esc(m.id)}" style="--card-accent:${m.accent}">
        <div class="dm-sim-thumb">
          <canvas width="256" height="144" data-thumb-priority="high" data-sim-canvas="${esc(m.id)}"></canvas>
          ${tierBadgeHtml(m)}
        </div>
        <div class="dm-sim-name">${esc(m.preset.name)}</div>
      </button>
    `).join('');

    host.innerHTML = `
      <div class="dm-root dm-splitdeck">
        <header class="dm-split-topbar">
          <div class="dm-split-head-row">
            <div class="dm-split-search-wrap">
              <input type="search" id="dmSplitSearch" class="dm-split-search" placeholder="Search Studio, 3D HDR, Volcano, Supernova, Decks…" value="${esc(ui.splitQuery)}" autocomplete="off" aria-label="Search visuals by vibe, hardware, or color">
            </div>
            ${buildTopChromeControls('splitdeck', { hideArchiveBtn: true })}
          </div>
          <div class="dm-split-facets">
            <div class="dm-seg" role="group" aria-label="Tier filter">${tierChipsHtml}</div>
            <div class="dm-seg" role="group" aria-label="Vibe filter">
              ${[['all', 'All'], ['warm', 'Warm'], ['cool', 'Cool'], ['minimal', 'Minimal'], ['hardware', 'Hardware']].map(([id, lbl]) => `<button type="button" class="dm-seg-btn ${ui.splitVibe === id ? 'active' : ''}" data-vibe="${id}">${lbl}</button>`).join('')}
            </div>
            <div class="dm-swatches" role="group" aria-label="Color mood filter">${swatchHtml}</div>
          </div>
        </header>

        <div class="dm-split-body">
          <div class="dm-split-list-col">
            <div class="dm-split-list-head">
              <span>Presets (${filtered.length})</span>
              ${(ui.splitQuery || ui.splitTier !== 'studio' || ui.splitVibe !== 'all' || ui.splitColor !== 'all')
                ? `<button type="button" class="dm-link-btn" id="dmSplitReset">Clear filters</button>` : ''}
            </div>
            <div class="dm-split-list" id="dmSplitList">
              ${rowsHtml || `<div class="dm-empty-state">No visuals match these filters.</div>`}
              ${filtered.length > visibleList.length ? `<button type="button" class="dm-ghost-btn dm-load-more" id="dmSplitMore">Show all ${filtered.length} matches</button>` : ''}
            </div>
          </div>

          <div class="dm-split-preview-col">
            ${selected ? `
              <div class="dm-split-stage-card" style="--card-accent:${selected.accent}">
                <div class="dm-split-stage-head">
                  <div>
                    <h3 class="dm-split-stage-title">${esc(selected.preset.name)}</h3>
                    <div class="dm-split-stage-sub">${esc(selected.preset.category)} · ${esc(selected.engineBadge)}</div>
                  </div>
                  <div class="dm-split-stage-actions">
                    <button type="button" class="dm-fav-btn ${isFav(selected.id) ? 'fav' : ''}" id="dmSplitFav" aria-label="Toggle favorite">${isFav(selected.id) ? '★' : '☆'}</button>
                    <button type="button" class="dm-primary-btn" id="dmSplitLoad">Load Visual</button>
                  </div>
                </div>
                <div class="dm-split-stage-frame">
                  <canvas width="640" height="360" data-thumb-priority="high" id="dmSplitHeroCanvas"></canvas>
                  ${tierBadgeHtml(selected)}
                </div>
                <p class="dm-split-stage-tag">${esc(selected.preset.tag)}</p>
              </div>

              <div class="dm-similar-section">
                <div class="dm-similar-title">Similar Vibes</div>
                <div class="dm-similar-grid">${similarHtml}</div>
              </div>
            ` : `<div class="dm-empty-state">Select a visual or relax your filters to preview.</div>`}
          </div>
        </div>
      </div>
    `;

    bindChromeControls(host);

    if (selected) {
      const heroCvs = host.querySelector('#dmSplitHeroCanvas');
      if (heroCvs) ctx.enqueueThumbnail(heroCvs, selected.preset, ctx.isLightTheme());
    }
    similar.forEach((m) => {
      const cvs = host.querySelector(`[data-sim-canvas="${CSS.escape(m.id)}"]`);
      if (cvs) ctx.enqueueThumbnail(cvs, m.preset, ctx.isLightTheme());
    });
    visibleList.slice(0, 36).forEach((m) => {
      const cvs = host.querySelector(`[data-split-canvas="${CSS.escape(m.id)}"]`);
      if (cvs) ctx.enqueueThumbnail(cvs, m.preset, ctx.isLightTheme());
    });
    requestAnimationFrame(() => ctx.prioritizeThumbnails(host));

    const searchInput = host.querySelector('#dmSplitSearch');
    if (searchInput) {
      searchInput.oninput = () => {
        ui.splitQuery = searchInput.value;
        ui.splitLimit = 100;
        renderSplitDeck(host);
        const nextInp = host.querySelector('#dmSplitSearch');
        if (nextInp) {
          nextInp.focus();
          nextInp.setSelectionRange(nextInp.value.length, nextInp.value.length);
        }
      };
      searchInput.onkeydown = (e) => {
        if (!filtered.length) return;
        const curIdx = Math.max(0, filtered.findIndex((m) => m.id === ui.splitSelectedId));
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          ui.splitSelectedId = filtered[(curIdx + 1) % filtered.length].id;
          renderSplitDeck(host);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          ui.splitSelectedId = filtered[(curIdx - 1 + filtered.length) % filtered.length].id;
          renderSplitDeck(host);
        } else if (e.key === 'Enter' && selected) {
          e.preventDefault();
          ctx.onPickPreset(selected.preset, e, { allowArchived: selected.isArchived });
        }
      };
    }

    host.querySelectorAll('[data-tier]').forEach((btn) => {
      btn.onclick = () => {
        ui.splitTier = btn.dataset.tier || 'studio';
        if (ui.splitTier === 'archive' && !isArchiveOn()) {
          ctx.setShowArchive?.(true);
        }
        renderSplitDeck(host);
      };
    });

    host.querySelectorAll('[data-vibe]').forEach((btn) => {
      btn.onclick = () => {
        ui.splitVibe = btn.dataset.vibe;
        renderSplitDeck(host);
      };
    });

    host.querySelectorAll('[data-color]').forEach((btn) => {
      btn.onclick = () => {
        const cid = btn.dataset.color;
        ui.splitColor = ui.splitColor === cid ? 'all' : cid;
        renderSplitDeck(host);
      };
    });

    host.querySelector('#dmSplitReset')?.addEventListener('click', () => {
      ui.splitQuery = '';
      ui.splitTier = 'studio';
      ui.splitVibe = 'all';
      ui.splitColor = 'all';
      renderSplitDeck(host);
    });

    host.querySelector('#dmSplitMore')?.addEventListener('click', () => {
      ui.splitLimit = filtered.length;
      renderSplitDeck(host);
    });

    host.querySelectorAll('.dm-split-row').forEach((btn) => {
      btn.onclick = (e) => {
        const id = btn.dataset.splitId;
        if (id === ui.splitSelectedId && selected) {
          ctx.onPickPreset(selected.preset, e, { allowArchived: selected.isArchived });
        } else {
          ui.splitSelectedId = id;
          renderSplitDeck(host);
        }
      };
    });

    host.querySelector('#dmSplitLoad')?.addEventListener('click', (e) => {
      if (selected) ctx.onPickPreset(selected.preset, e, { allowArchived: selected.isArchived });
    });

    host.querySelector('#dmSplitFav')?.addEventListener('click', () => {
      if (selected) {
        ctx.onToggleFavorite(selected.id);
        renderSplitDeck(host);
      }
    });

    host.querySelectorAll('.dm-sim-card').forEach((btn) => {
      btn.onclick = () => {
        ui.splitSelectedId = btn.dataset.simId;
        renderSplitDeck(host);
      };
    });
  }

  /* ============================================================================
     CONCEPT 4: TACTILE STUDIO MOOD DIAL & XY VIBE PAD
     ============================================================================ */
  function renderMoodDial(host) {
    const { items } = getIndex();
    const includeArchive = isArchiveOn();
    const visibleStops = includeArchive
      ? MOOD_DIAL_STOPS
      : MOOD_DIAL_STOPS.filter((s) => s.id !== 'retro' && s.id !== 'organic');

    if (!visibleStops.some((s) => s.id === ui.dialRealm)) {
      ui.dialRealm = 'all';
    }

    const result = scoreVibePadMatches(items, {
      dialRealmId: ui.dialRealm,
      x: ui.vibeX,
      y: ui.vibeY,
      shufflePage: ui.vibeShufflePage,
      limit: 9,
      includeArchive,
    });

    const activeStop = visibleStops.find((s) => s.id === ui.dialRealm) || visibleStops[0];

    const ticksSvg = Array.from({ length: 36 }, (_, i) => {
      const deg = i * 10;
      const major = i % 3 === 0;
      return `<line x1="100" y1="${major ? 10 : 14}" x2="100" y2="21" stroke="${major ? '#e5b96e' : 'rgba(229,185,110,0.42)'}" stroke-width="${major ? 1.8 : 1}" transform="rotate(${deg} 100 100)"/>`;
    }).join('');

    const stopsHtml = visibleStops.map((s) => `
      <button type="button" class="dm-dial-stop ${ui.dialRealm === s.id ? 'active' : ''}" data-dial-realm="${s.id}">
        ${esc(s.label)}
      </button>
    `).join('');

    const cardsHtml = result.items.map((m) => `
      <div class="dm-mood-card ${m.id === ctx.getActivePresetId() ? 'active' : ''}" role="button" tabindex="0" data-mood-pick="${esc(m.id)}" style="--card-accent:${m.accent}" aria-label="${esc(m.preset.name)} — ${esc(m.preset.category)}">
        <div class="dm-mood-thumb">
          <canvas width="448" height="252" data-mood-canvas="${esc(m.id)}"></canvas>
          ${tierBadgeHtml(m)}
          <button type="button" class="dm-card-fav ${isFav(m.id) ? 'fav' : ''}" data-mood-fav="${esc(m.id)}" aria-label="Favorite ${esc(m.preset.name)}">${isFav(m.id) ? '★' : '☆'}</button>
        </div>
        <div class="dm-mood-card-meta">
          <div class="dm-mood-card-name">${esc(m.preset.name)}</div>
          <div class="dm-mood-card-sub">${esc(m.preset.category)} · ${esc(m.engineBadge)}</div>
        </div>
      </div>
    `).join('');

    const pctX = Math.round(ui.vibeX * 100);
    const pctY = Math.round(ui.vibeY * 100);

    host.innerHTML = `
      <div class="dm-root dm-mooddial">
        <aside class="dm-console-col">
          <div class="dm-console-head">
            <div>
              <h2 class="dm-title">Realm Selector</h2>
              <div class="dm-console-sub">${esc(activeStop.label)} · ${result.totalPool} active matches</div>
            </div>
            <div class="dm-console-mobile-chrome">${buildTopChromeControls('mooddial')}</div>
          </div>

          <div class="dm-rotary-wrap">
            <button type="button" class="dm-rotary-knob-btn" id="dmRotaryCycle" aria-label="Cycle realm selector dial (currently ${esc(activeStop.label)})" title="Click to step realm">
              <svg class="dm-rotary-svg" viewBox="0 0 200 200" aria-hidden="true">
                ${ticksSvg}
              </svg>
              <div class="dm-rotary-cap" style="transform:rotate(${activeStop.angle}deg)">
                <span class="dm-rotary-notch"></span>
              </div>
            </button>
            <div class="dm-dial-stops" role="group" aria-label="Realm selector stops">${stopsHtml}</div>
          </div>

          <div class="dm-vibepad-block">
            <div class="dm-vibepad-title-row">
              <span class="dm-vibepad-title">Vibe Pad</span>
              <span class="dm-vibepad-coords mono">Density ${pctX}% · Cool ${pctY}%</span>
            </div>
            <div class="dm-vibepad-axis-top"><span>Minimal</span><span>Dense</span></div>
            <div class="dm-vibepad-frame">
              <span class="dm-vibepad-side-l">Warm Analog</span>
              <div class="dm-vibepad-grid" id="dmVibePad" role="slider" tabindex="0" aria-label="Vibe Pad XY Selector" aria-valuetext="Density ${pctX}%, Coolness ${pctY}%">
                <div class="dm-vibepad-cross-h" style="top:${pctY}%"></div>
                <div class="dm-vibepad-cross-v" style="left:${pctX}%"></div>
                <div class="dm-vibepad-puck" style="left:${pctX}%;top:${pctY}%">+</div>
              </div>
              <span class="dm-vibepad-side-r">Cool Sci-Fi</span>
            </div>
            <div class="dm-vibepad-footer">
              <button type="button" class="dm-reshuffle-btn" id="dmReshuffle9">Reshuffle 9</button>
              <span class="dm-page-meta mono">Batch ${result.page + 1} / ${Math.max(1, result.totalPages)}</span>
            </div>
          </div>
        </aside>

        <section class="dm-mood-grid-col">
          <div class="dm-mood-grid-topbar">
            <div class="dm-mood-grid-status">Curated 9 · ${esc(activeStop.label)}</div>
            ${buildTopChromeControls('mooddial')}
          </div>
          <div class="dm-mood-grid">
            ${cardsHtml || `<div class="dm-empty-state">No presets in this realm.</div>`}
          </div>
        </section>
      </div>
    `;

    bindChromeControls(host);

    result.items.forEach((m) => {
      const cvs = host.querySelector(`[data-mood-canvas="${CSS.escape(m.id)}"]`);
      if (cvs) ctx.enqueueThumbnail(cvs, m.preset, ctx.isLightTheme());
    });
    requestAnimationFrame(() => ctx.prioritizeThumbnails(host));

    host.querySelector('#dmRotaryCycle')?.addEventListener('click', () => {
      const idx = visibleStops.findIndex((s) => s.id === ui.dialRealm);
      ui.dialRealm = visibleStops[(idx + 1) % visibleStops.length].id;
      ui.vibeShufflePage = 0;
      renderMoodDial(host);
    });

    host.querySelectorAll('[data-dial-realm]').forEach((btn) => {
      btn.onclick = () => {
        ui.dialRealm = btn.dataset.dialRealm;
        ui.vibeShufflePage = 0;
        renderMoodDial(host);
      };
    });

    host.querySelector('#dmReshuffle9')?.addEventListener('click', () => {
      ui.vibeShufflePage += 1;
      renderMoodDial(host);
    });

    const pad = host.querySelector('#dmVibePad');
    if (pad) {
      let dragging = false;
      const updateFromPointer = (clientX, clientY, commitRender) => {
        const rect = pad.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        ui.vibeX = Math.max(0.02, Math.min(0.98, (clientX - rect.left) / rect.width));
        ui.vibeY = Math.max(0.02, Math.min(0.98, (clientY - rect.top) / rect.height));
        ui.vibeShufflePage = 0;
        const pX = Math.round(ui.vibeX * 100);
        const pY = Math.round(ui.vibeY * 100);
        const puck = pad.querySelector('.dm-vibepad-puck');
        const ch = pad.querySelector('.dm-vibepad-cross-h');
        const cv = pad.querySelector('.dm-vibepad-cross-v');
        if (puck) { puck.style.left = `${pX}%`; puck.style.top = `${pY}%`; }
        if (ch) ch.style.top = `${pY}%`;
        if (cv) cv.style.left = `${pX}%`;
        if (commitRender) renderMoodDial(host);
      };

      pad.addEventListener('pointerdown', (e) => {
        dragging = true;
        try { pad.setPointerCapture(e.pointerId); } catch {}
        updateFromPointer(e.clientX, e.clientY, false);
      });
      pad.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        updateFromPointer(e.clientX, e.clientY, false);
      });
      pad.addEventListener('pointerup', (e) => {
        if (!dragging) return;
        dragging = false;
        try { pad.releasePointerCapture(e.pointerId); } catch {}
        updateFromPointer(e.clientX, e.clientY, true);
      });
    }

    host.querySelectorAll('[data-mood-pick]').forEach((card) => {
      const m = result.items.find((x) => x.id === card.dataset.moodPick);
      if (!m) return;
      card.onclick = (e) => {
        if (e.target.closest('[data-mood-fav]')) return;
        ctx.onPickPreset(m.preset, e, { allowArchived: m.isArchived });
      };
      card.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          ctx.onPickPreset(m.preset, e, { allowArchived: m.isArchived });
        }
      };
    });

    host.querySelectorAll('[data-mood-fav]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        ctx.onToggleFavorite(btn.dataset.moodFav);
        renderMoodDial(host);
      };
    });
  }

  /* ============================================================================
     CONCEPT 5: EDITORIAL CONTACT SHEET & FLOATING JUMP BAR
     ============================================================================ */
  function renderEditorial(host) {
    const { items, archiveCount } = getIndex();
    const includeArchive = isArchiveOn();
    if (!includeArchive && ui.editorialLens === 'archive') {
      ui.editorialLens = 'studio';
    }

    const chapters = buildEditorialChapters(items, ui.editorialLens, ui.editorialQuery, { includeArchive });
    const activePoolCount = includeArchive ? items.length : items.filter((m) => !m.isArchived).length;

    const visibleLenses = EDITORIAL_LENSES.filter((l) => !l.optIn || includeArchive);
    const lensTabsHtml = visibleLenses.map((l) => {
      const lbl = l.id === 'archive' ? `Classic Archive (${archiveCount})` : l.name;
      return `
        <button type="button" class="dm-ed-tab ${ui.editorialLens === l.id && !ui.editorialQuery ? 'active' : ''}" data-ed-lens="${l.id}">
          ${esc(lbl)}
        </button>
      `;
    }).join('');

    const chaptersHtml = chapters.map((ch) => {
      const isCollapsed = Boolean(ch.collapsible && ui.editorialArchiveCollapsed);
      const cards = isCollapsed ? '' : ch.items.map((m) => `
        <div class="dm-ed-card ${m.id === ctx.getActivePresetId() ? 'active' : ''}" role="button" tabindex="0" data-ed-pick="${esc(m.id)}" style="--card-accent:${m.accent}" aria-label="${esc(m.preset.name)} — ${esc(ch.title)}">
          <div class="dm-ed-thumb">
            <canvas width="448" height="252" data-ed-canvas="${esc(m.id)}"></canvas>
            ${tierBadgeHtml(m)}
            <button type="button" class="dm-card-fav ${isFav(m.id) ? 'fav' : ''}" data-ed-fav="${esc(m.id)}" aria-label="Favorite ${esc(m.preset.name)}">${isFav(m.id) ? '★' : '☆'}</button>
          </div>
          <div class="dm-ed-card-title">${esc(m.preset.name)}</div>
          <div class="dm-ed-card-sub">${esc(m.preset.tag)}</div>
        </div>
      `).join('');

      return `
        <section class="dm-ed-chapter ${isCollapsed ? 'is-collapsed' : ''}" data-chapter-id="${esc(ch.id)}">
          <div class="dm-ed-chapter-head">
            <div class="dm-ed-chapter-titles">
              <h3 class="dm-ed-chapter-name">${esc(ch.title)}</h3>
              <span class="dm-ed-chapter-count mono">· ${ch.items.length} Visuals</span>
              ${ch.collapsible ? `<button type="button" class="dm-link-btn" id="dmToggleEdArchiveStrip">${isCollapsed ? 'Expand Archive' : 'Collapse Archive'}</button>` : ''}
            </div>
            ${isCollapsed ? '' : `
              <div class="dm-ed-strip-arrows">
                <button type="button" class="dm-strip-arrow" data-scroll-dir="-1" aria-label="Scroll ${esc(ch.title)} left">‹</button>
                <button type="button" class="dm-strip-arrow" data-scroll-dir="1" aria-label="Scroll ${esc(ch.title)} right">›</button>
              </div>
            `}
          </div>
          ${isCollapsed ? '' : `<div class="dm-ed-strip ${ch.id === 'tier-cinema3d' ? 'is-flagship-strip' : ''}">${cards}</div>`}
        </section>
      `;
    }).join('');

    const jumpSheetHtml = GALLERY_REALMS.map((realm) => {
      const activeSuites = realm.suites.filter((s) => (
        includeArchive || items.some((m) => !m.isArchived && m.preset.category === s.id)
      ));
      if (!activeSuites.length) return '';
      return `
        <div class="dm-jump-realm">
          <div class="dm-jump-realm-name">${esc(realm.name)}</div>
          <div class="dm-jump-suites">
            ${activeSuites.map((s) => `
              <button type="button" class="dm-jump-suite-btn" data-jump-suite="${esc(s.id)}" data-jump-realm="${realm.id}">
                ${esc(s.id)}
              </button>
            `).join('')}
          </div>
        </div>
      `;
    }).join('');

    host.innerHTML = `
      <div class="dm-root dm-editorial">
        <header class="dm-ed-topbar">
          <nav class="dm-ed-tabs" aria-label="Editorial visual lenses">${lensTabsHtml}</nav>
          <div class="dm-ed-right">
            <input type="search" id="dmEdSearch" class="dm-search-input dm-ed-search" placeholder="Search ${activePoolCount} visuals…" value="${esc(ui.editorialQuery)}" autocomplete="off" aria-label="Search visuals">
            ${buildTopChromeControls('editorial')}
          </div>
        </header>

        <div class="dm-ed-scroll" id="dmEdScroll">
          ${chaptersHtml || `<div class="dm-empty-state">No visuals match "${esc(ui.editorialQuery)}".</div>`}
        </div>

        ${ui.editorialJumpOpen ? `
          <div class="dm-jump-backdrop" id="dmJumpBackdrop"></div>
          <div class="dm-jump-sheet" id="dmJumpSheet" role="dialog" aria-label="Jump to any realm or suite">
            <div class="dm-jump-sheet-head">
              <strong>Jump to Realm &amp; Suite</strong>
              <button type="button" class="dm-close-btn" id="dmJumpClose" aria-label="Close realm jumper">×</button>
            </div>
            <div class="dm-jump-sheet-body">${jumpSheetHtml}</div>
          </div>
        ` : ''}

        <div class="dm-floating-dock" role="toolbar" aria-label="Quick directory actions">
          <button type="button" class="dm-dock-btn ${ui.editorialJumpOpen ? 'active' : ''}" id="dmDockJump">Jump to Realm</button>
          <span class="dm-dock-sep" aria-hidden="true">·</span>
          <span class="dm-dock-count mono">${activePoolCount} Active Visuals</span>
          <span class="dm-dock-sep" aria-hidden="true">·</span>
          <button type="button" class="dm-dock-btn dm-dock-gold" id="dmDockShuffle">Shuffle</button>
        </div>
      </div>
    `;

    bindChromeControls(host);

    const byId = getIndex().byId;
    host.querySelectorAll('[data-ed-canvas]').forEach((cvs) => {
      const m = byId.get(cvs.dataset.edCanvas);
      if (m) ctx.enqueueThumbnail(cvs, m.preset, ctx.isLightTheme());
    });
    requestAnimationFrame(() => ctx.prioritizeThumbnails(host));

    host.querySelector('#dmToggleEdArchiveStrip')?.addEventListener('click', () => {
      ui.editorialArchiveCollapsed = !ui.editorialArchiveCollapsed;
      renderEditorial(host);
    });

    const searchInput = host.querySelector('#dmEdSearch');
    if (searchInput) {
      searchInput.oninput = () => {
        ui.editorialQuery = searchInput.value;
        ui.editorialJumpOpen = false;
        renderEditorial(host);
        const nextInp = host.querySelector('#dmEdSearch');
        if (nextInp) {
          nextInp.focus();
          nextInp.setSelectionRange(nextInp.value.length, nextInp.value.length);
        }
      };
    }

    host.querySelectorAll('[data-ed-lens]').forEach((btn) => {
      btn.onclick = () => {
        ui.editorialLens = btn.dataset.edLens;
        ui.editorialQuery = '';
        ui.editorialJumpOpen = false;
        ui.editorialFocusSuite = null;
        renderEditorial(host);
      };
    });

    host.querySelectorAll('.dm-ed-chapter').forEach((sec) => {
      const strip = sec.querySelector('.dm-ed-strip');
      sec.querySelectorAll('.dm-strip-arrow').forEach((arr) => {
        arr.onclick = () => {
          if (!strip) return;
          const dir = Number(arr.dataset.scrollDir) || 1;
          strip.scrollBy({ left: dir * Math.max(320, strip.clientWidth * 0.72), behavior: 'smooth' });
        };
      });
    });

    host.querySelectorAll('[data-ed-pick]').forEach((card) => {
      const m = byId.get(card.dataset.edPick);
      if (!m) return;
      card.onclick = (e) => {
        if (e.target.closest('[data-ed-fav]')) return;
        ctx.onPickPreset(m.preset, e, { allowArchived: m.isArchived });
      };
      card.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          ctx.onPickPreset(m.preset, e, { allowArchived: m.isArchived });
        }
      };
    });

    host.querySelectorAll('[data-ed-fav]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        ctx.onToggleFavorite(btn.dataset.edFav);
        renderEditorial(host);
      };
    });

    host.querySelector('#dmDockJump')?.addEventListener('click', () => {
      ui.editorialJumpOpen = !ui.editorialJumpOpen;
      renderEditorial(host);
    });

    host.querySelector('#dmJumpClose')?.addEventListener('click', () => {
      ui.editorialJumpOpen = false;
      renderEditorial(host);
    });

    host.querySelector('#dmJumpBackdrop')?.addEventListener('click', () => {
      ui.editorialJumpOpen = false;
      renderEditorial(host);
    });

    host.querySelector('#dmDockShuffle')?.addEventListener('click', () => {
      ctx.onShuffle();
    });

    host.querySelectorAll('[data-jump-suite]').forEach((btn) => {
      btn.onclick = () => {
        const suiteId = btn.dataset.jumpSuite;
        const sample = items.find((m) => m.preset.category === suiteId && (includeArchive || !m.isArchived));
        if (sample?.tier === 'hardware') {
          ui.editorialLens = 'hardware';
          ui.editorialFocusSuite = suiteId === 'Hardware Decks' ? 'Reference Hardware Decks' : suiteId;
        } else if (sample?.tier === 'archive') {
          ui.editorialLens = 'archive';
          ui.editorialFocusSuite = suiteId;
        } else {
          ui.editorialLens = 'studio';
          ui.editorialFocusSuite = suiteId === 'Cinema 3D Showcase' ? 'Cinema 3D Flagships' : suiteId;
        }
        ui.editorialQuery = '';
        ui.editorialJumpOpen = false;
        renderEditorial(host);
      };
    });

    if (ui.editorialFocusSuite) {
      const target = host.querySelector(`.dm-ed-chapter[data-chapter-id="${CSS.escape(ui.editorialFocusSuite)}"]`);
      if (target) {
        requestAnimationFrame(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      }
      ui.editorialFocusSuite = null;
    }
  }

  return {
    render,
    focusCategory,
  };
}
