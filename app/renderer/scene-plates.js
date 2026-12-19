// Sonora — High-Resolution Photographic & Museum Art Plate Registry
// Loads full-resolution 16:9 scene plates from ./plates/ (dev/Electron) or
// embedded window.__SONORA_PLATES__ data URIs (standalone offline HTML bundle).

export const SCENE_PLATE_FILES = Object.freeze({
  solardome: 'eco_dome_atrium.jpg',
  treehouse: 'moonlit_spruce_treehouse.jpg',
  mansion: 'oculus_glass_villa.jpg',
  hokusai3d: 'great_wave_kanagawa.jpg',
  'ukiyo-great-wave': 'great_wave_kanagawa.jpg',
  prism: 'optical_prism_bench.jpg',
  ryokan: 'zen_koi_sanctuary.jpg',
  dyson3d: 'dyson_swarm_megastructure.jpg',
  'qcos-dyson': 'dyson_swarm_megastructure.jpg',
  organhall3d: 'baroque_pipe_organ_hall.jpg',
  icecavern3d: 'subglacial_ice_cavern.jpg',
  stealthhangar3d: 'stealth_wind_tunnel_hangar.jpg',
  carsunset3d: 'convertible_cockpit_dash.jpg',
  carrain3d: 'autobahn_gt_cockpit.jpg',
  carcockpit3d: 'jdm_wangan_cockpit.jpg',
  carcyber3d: 'hypercar_oled_cockpit.jpg',
  carvideo3d: 'jdm_wangan_cockpit.jpg',
  cararcade3d: 'outrun_retro_cockpit.jpg',
  wyland3d: 'wyland_reef_sanctuary.jpg',
  holoLiquidLaserCar3d: 'liquid_laser_coupe.jpg',
  holoResinVein3d: 'psywhisper_resin_gallery.jpg',
  // Studio-isolated high-resolution dynamic compositing assets (alpha-keyed craft, cockpit surrounds & cosmos)
  'sprite-f22': 'f22_raptor_profile.jpg',
  'sprite-f117': 'f117_nighthawk_top.jpg',
  'sprite-sr71': 'sr71_blackbird_profile.jpg',
  'cockpit-countach': 'countach_binnacle_leather.jpg',
  'cockpit-lfa': 'lfa_carbon_cockpit.jpg',
  'cosmos-crab': 'crab_nebula_deepfield.jpg',
  t38freedom3d: 'nasa_t38_freedom250.jpg',
  marinespec3d: 'marine_specimen_trio.jpg',
  gt3rslivery3d: 'gt3rs_liquid_livery.jpg',
  // Photorealistic cinema horizon plates & studio-isolated chase sprites for arcade & street realms
  'sprite-coastal-palm': 'sprite_coastal_palm.jpg',
  'sprite-testarossa-rear': 'sprite_testarossa_rear.jpg',
  'arc8-daytona': 'daytona_speedway_dusk.jpg',
  'sprite-stockcar-rear': 'sprite_stockcar_rear.jpg',
  'arc8-tron': 'tron_obsidian_grid_horizon.jpg',
  'arc8-akihabara': 'akihabara_rain_canyon.jpg',
  'cine-shibuya': 'akihabara_rain_canyon.jpg',
  'cine-dolomites': 'dolomites_alpenglow_lake.jpg',
  'cine-kyoto': 'kyoto_torii_bamboo.jpg',
  'cine-venice': 'venice_grand_canal_dusk.jpg',
  'cine-sahara': 'sahara_erg_dusk.jpg',
});

const plateCache = new Map();
const imageByFile = new Map();
const keyedSpriteCache = new Map();

function resolvePlateSrc(filename) {
  if (typeof window !== 'undefined' && window.__SONORA_PLATES__ && window.__SONORA_PLATES__[filename]) {
    return window.__SONORA_PLATES__[filename];
  }
  return `./plates/${filename}`;
}

function loadByFilename(filename) {
  if (imageByFile.has(filename)) return imageByFile.get(filename);

  const entry = {
    filename,
    img: null,
    ready: false,
    failed: false,
    width: 0,
    height: 0,
    promise: Promise.resolve(null),
  };

  if (typeof Image === 'undefined') {
    imageByFile.set(filename, entry);
    return entry;
  }

  const img = new Image();
  img.decoding = 'async';
  entry.img = img;

  entry.promise = new Promise((resolve) => {
    img.onload = () => {
      entry.ready = img.naturalWidth > 0 && img.naturalHeight > 0;
      entry.width = img.naturalWidth || img.width || 0;
      entry.height = img.naturalHeight || img.height || 0;
      resolve(entry);
    };
    img.onerror = () => {
      entry.failed = true;
      resolve(entry);
    };
    img.src = resolvePlateSrc(filename);
    if (img.complete && img.naturalWidth > 0) {
      entry.ready = true;
      entry.width = img.naturalWidth;
      entry.height = img.naturalHeight;
      resolve(entry);
    }
  });

  imageByFile.set(filename, entry);
  return entry;
}

export function hasScenePlateKey(key) {
  return Boolean(SCENE_PLATE_FILES[key]);
}

export function getScenePlate(key) {
  const filename = SCENE_PLATE_FILES[key];
  if (!filename) return null;
  if (plateCache.has(key)) return plateCache.get(key);
  const entry = loadByFilename(filename);
  plateCache.set(key, entry);
  return entry;
}

export function preloadAllScenePlates() {
  const uniqueFiles = Array.from(new Set(Object.values(SCENE_PLATE_FILES)));
  return Promise.all(uniqueFiles.map((f) => loadByFilename(f).promise));
}

/**
 * Removes solid pitch-black studio background from a studio-isolated high-resolution
 * aircraft/hardware sprite using a 4-neighbor border-seeded flood fill so interior
 * dark stealth panels and intakes remain 100% opaque while exterior black becomes
 * crisply transparent with smooth 1-pixel anti-aliased edge feathering.
 */
export function getKeyedSprite(key, opts = {}) {
  const threshold = Number(opts.threshold) || 18;
  const maxDim = Number(opts.maxDim) || 1120;
  const bottomCutoff = Number(opts.bottomCutoff) || 1.0;
  const interiorKey = Boolean(opts.interiorKey);
  const cacheKey = `${key}:${threshold}:${maxDim}:${bottomCutoff}:${interiorKey ? 1 : 0}`;
  if (keyedSpriteCache.has(cacheKey)) {
    const cached = keyedSpriteCache.get(cacheKey);
    if (cached.ready) return cached;
  }

  const entry = getScenePlate(key);
  if (!entry || !entry.ready || !entry.img || typeof document === 'undefined') {
    return null;
  }

  const iw = entry.width || entry.img.naturalWidth || 1024;
  const ih = entry.height || entry.img.naturalHeight || 576;
  const scale = Math.min(1, maxDim / Math.max(iw, ih));
  const cw = Math.max(16, Math.round(iw * scale));
  const ch = Math.max(16, Math.round(ih * scale));
  const cutY = Math.round(ch * Math.min(1, Math.max(0.5, bottomCutoff)));

  const off = document.createElement('canvas');
  off.width = cw;
  off.height = ch;
  const octx = off.getContext('2d', { willReadFrequently: true });
  if (!octx) return null;
  octx.drawImage(entry.img, 0, 0, cw, ch);

  const imgData = octx.getImageData(0, 0, cw, ch);
  const px = imgData.data;
  const total = cw * ch;
  const bgMask = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  const isBgPixel = (idx) => {
    const y = (idx / cw) | 0;
    if (y >= cutY) return true;
    const p = idx << 2;
    const r = px[p], g = px[p + 1], b = px[p + 2];
    const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
    return mx <= threshold;
  };

  const enqueue = (x, y) => {
    const idx = y * cw + x;
    if (bgMask[idx] || !isBgPixel(idx)) return;
    bgMask[idx] = 1;
    queue[qTail++] = idx;
  };

  for (let x = 0; x < cw; x++) {
    enqueue(x, 0);
    enqueue(x, ch - 1);
  }
  for (let y = 1; y < ch - 1; y++) {
    enqueue(0, y);
    enqueue(cw - 1, y);
  }

  while (qHead < qTail) {
    const idx = queue[qHead++];
    const x = idx % cw;
    const y = (idx - x) / cw;
    if (x > 0) enqueue(x - 1, y);
    if (x < cw - 1) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y < ch - 1) enqueue(x, y + 1);
  }

  // Optionally mark interior pure-black sky pockets (e.g., gaps between botanical palm fronds)
  if (interiorKey) {
    const innerThresh = Math.max(8, threshold - 2);
    for (let idx = 0; idx < total; idx++) {
      if (bgMask[idx]) continue;
      const p = idx << 2;
      const r = px[p], g = px[p + 1], b = px[p + 2];
      const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
      if (mx <= innerThresh) bgMask[idx] = 1;
    }
  }

  // Zero alpha on flooded background & compute tight foreground bounding box
  let minX = cw, minY = ch, maxX = 0, maxY = 0;
  for (let y = 0; y < ch; y++) {
    const row = y * cw;
    for (let x = 0; x < cw; x++) {
      const idx = row + x;
      const p = idx << 2;
      if (bgMask[idx]) {
        px[p + 3] = 0;
      } else {
        // Soft 1-pixel anti-alias fringe where foreground touches flooded black
        const touchBg = (x > 0 && bgMask[idx - 1])
          || (x < cw - 1 && bgMask[idx + 1])
          || (y > 0 && bgMask[idx - cw])
          || (y < ch - 1 && bgMask[idx + cw]);
        if (touchBg) {
          const lum = Math.max(px[p], px[p + 1], px[p + 2]);
          const featherSpan = interiorKey ? 34 : 26;
          if (lum < threshold + featherSpan) {
            const a = Math.max(0, Math.min(255, Math.round(((lum - threshold * 0.65) / (featherSpan + 2)) * 255)));
            px[p + 3] = a;
          }
        }
        if (px[p + 3] > 24) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }

  octx.putImageData(imgData, 0, 0);
  if (maxX <= minX || maxY <= minY) {
    minX = 0; minY = 0; maxX = cw - 1; maxY = ch - 1;
  }

  // Crop tightly into a clean sprite canvas for crisp proportional placement
  const bw = Math.max(1, maxX - minX + 1);
  const bh = Math.max(1, maxY - minY + 1);
  const cropped = document.createElement('canvas');
  cropped.width = bw;
  cropped.height = bh;
  const cctx = cropped.getContext('2d');
  if (cctx) {
    cctx.drawImage(off, minX, minY, bw, bh, 0, 0, bw, bh);
  }

  const result = {
    ready: true,
    canvas: cropped,
    width: bw,
    height: bh,
    aspect: bw / bh,
  };
  keyedSpriteCache.set(cacheKey, result);
  return result;
}

/**
 * Draws a high-resolution plate onto a 2D Canvas using cover framing with optional
 * sub-pixel parallax shift and zoom while preserving maximum sharpness.
 */
export function drawCoverPlate(ctx, entry, w, h, opts = {}) {
  if (!entry || !entry.ready || !entry.img) return null;
  const img = entry.img;
  const iw = entry.width || img.naturalWidth || 1600;
  const ih = entry.height || img.naturalHeight || 900;
  const zoom = Math.max(1.0, Number(opts.zoom) || 1.0);
  const ox = Number(opts.ox) || 0;
  const oy = Number(opts.oy) || 0;
  const scale = Math.max(w / iw, h / ih) * zoom;
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = (w - dw) * 0.5 + ox;
  const dy = (h - dh) * 0.5 + oy;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
  return { dx, dy, dw, dh, scale };
}
