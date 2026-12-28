// Sonora — Public Preset Studio & Customizer Drawer Component
// First-class public authoring UI open to all users (zero hidden URL/CLI flags).
// Named ES exports ONLY.

import { getPresetMacros, getMacroValues, setMacroValue, resetPresetMacros } from './preset-macros.js';
import { VFD_PHOSPHOR_THEMES, VFD_CHASSIS_FINISHES, resolveVfdTheme } from './vfd-optics-kit.js';
import { linkSonoraGlsl, validateGlslSource, formatShaderCompileError } from './glsl-stdlib.js';
import {
  PRESET_FILE_EXT,
  BUILT_IN_SHADER_TEMPLATES,
  getSdkMacrosForPreset,
  saveUserPresetVariant,
  deleteUserPresetVariant,
  getPresetOpticalOverrides,
  setPresetOpticalOverrides,
  resetPresetOpticalOverrides,
  exportPresetJson,
  importPresetJson,
} from './preset-sdk.js';

const STYLE_TAG_ATTR = 'data-sonora-preset-studio';
const TAB_IDS = ['customize', 'workshop', 'share'];
const STDLIB_INCLUDE_CHIPS = [
  '#include <sonora/math>',
  '#include <sonora/sdf_aa>',
  '#include <sonora/noise_curl>',
  '#include <sonora/optics_dispersion>',
  '#include <sonora/blackbody>',
];

const FALLBACK_CSS = `@layer ps-base {
  dialog.ps-drawer {
    position: fixed;
    inset: 12px 12px 12px auto;
    margin: 0;
    padding: 0;
    width: min(440px, calc(100vw - 24px));
    max-width: calc(100vw - 24px);
    height: calc(100vh - 24px);
    max-height: calc(100vh - 24px);
    border: 1px solid var(--border-strong, rgba(242, 232, 214, 0.18));
    border-radius: var(--radius-lg, 12px);
    background: linear-gradient(180deg, rgba(22, 20, 17, 0.96), rgba(11, 10, 9, 0.97));
    color: var(--fg, #f0ebe2);
    font-family: var(--font-sans, "Inter", -apple-system, BlinkMacSystemFont, sans-serif);
    font-size: 12.5px;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.08);
    backdrop-filter: blur(18px) saturate(1.2);
    flex-direction: column;
    overflow: hidden;
    z-index: 90;
  }
  dialog.ps-drawer:is(:popover-open, [open], .ps-open) {
    display: flex;
  }
  .ps-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 12px 14px;
    border-bottom: 1px solid var(--border, rgba(242, 232, 214, 0.1));
    background: rgba(255, 255, 255, 0.02);
  }
  .ps-title-wrap {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .ps-title {
    margin: 0;
    font-size: 13.5px;
    font-weight: 650;
    letter-spacing: 0.01em;
    color: var(--fg, #f0ebe2);
  }
  .ps-subtitle {
    margin: 0;
    font-size: 11px;
    color: var(--fg-muted, #9a9082);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ps-close-btn {
    border: 1px solid var(--border, rgba(242, 232, 214, 0.14));
    background: rgba(255, 255, 255, 0.04);
    color: var(--fg-secondary, #cfc5b7);
    border-radius: 6px;
    width: 28px;
    height: 28px;
    cursor: pointer;
    font-size: 14px;
    line-height: 1;
    display: grid;
    place-items: center;
    flex: none;
  }
  .ps-close-btn:hover {
    background: rgba(255, 255, 255, 0.1);
    color: var(--fg, #fff);
  }
  .ps-tablist {
    display: flex;
    overflow-x: auto;
    gap: 2px;
    padding: 0 10px;
    border-bottom: 1px solid var(--border, rgba(242, 232, 214, 0.1));
    background: rgba(0, 0, 0, 0.22);
    flex: none;
  }
  .ps-tab {
    position: relative;
    flex: 1 0 auto;
    border: 0;
    background: transparent;
    color: var(--fg-muted, #9a9082);
    padding: 10px 10px;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }
  .ps-tab:hover {
    color: var(--fg-secondary, #ded5c8);
  }
  .ps-tab[aria-selected="true"] {
    color: var(--accent, #49f5e0);
  }
  .ps-tab[aria-selected="true"]::after {
    content: "";
    position: absolute;
    inset: auto 8px 0;
    border-block-end: 2px solid var(--accent, #49f5e0);
  }
  .ps-body {
    flex: 1 1 auto;
    overflow-y: auto;
    min-height: 0;
  }
  .ps-panel-inner {
    padding: 12px 14px 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .ps-card {
    border: 1px solid var(--border, rgba(242, 232, 214, 0.1));
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.025);
    padding: 10px 11px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .ps-section-title {
    margin: 0;
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--fg-muted, #9a9082);
  }
  .ps-preset-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .ps-badge {
    font-size: 10px;
    font-weight: 600;
    padding: 2px 6px;
    border-radius: 999px;
    border: 1px solid var(--border-strong, rgba(242, 232, 214, 0.16));
    background: rgba(255, 255, 255, 0.05);
    color: var(--fg-secondary, #cfc5b7);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .ps-badge-variant {
    border-color: rgba(73, 245, 224, 0.4);
    color: #7bf7e6;
    background: rgba(73, 245, 224, 0.1);
  }
  .ps-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .ps-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .ps-row-wrap {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .ps-label {
    font-size: 11.5px;
    color: var(--fg-secondary, #d0c6b9);
  }
  .ps-val {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 11px;
    color: var(--fg, #f0ebe2);
    font-variant-numeric: tabular-nums;
  }
  .ps-range {
    width: 100%;
    accent-color: var(--accent, #dda050);
    cursor: pointer;
  }
  .ps-input, .ps-select, .ps-textarea {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid var(--border-strong, rgba(242, 232, 214, 0.16));
    border-radius: 6px;
    background: rgba(5, 5, 7, 0.72);
    color: var(--fg, #f0ebe2);
    padding: 6px 8px;
    font-size: 12px;
    font-family: inherit;
  }
  .ps-textarea {
    min-height: 110px;
    resize: vertical;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 11px;
    line-height: 1.45;
  }
  .ps-code {
    min-height: 220px;
    tab-size: 2;
    white-space: pre;
    overflow-wrap: normal;
    overflow-x: auto;
  }
  .ps-color-pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .ps-color-box {
    display: flex;
    align-items: center;
    gap: 6px;
    border: 1px solid var(--border, rgba(242, 232, 214, 0.12));
    border-radius: 6px;
    padding: 4px 6px;
    background: rgba(5, 5, 7, 0.55);
  }
  .ps-color-input {
    width: 24px;
    height: 20px;
    border: 0;
    padding: 0;
    background: transparent;
    cursor: pointer;
  }
  .ps-chip-row {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .ps-chip {
    border: 1px solid var(--border-strong, rgba(242, 232, 214, 0.16));
    background: rgba(255, 255, 255, 0.04);
    color: var(--fg-secondary, #cfc5b7);
    border-radius: 999px;
    padding: 3px 8px;
    font-size: 10.5px;
    font-family: var(--font-mono, ui-monospace, monospace);
    cursor: pointer;
  }
  .ps-chip:hover {
    border-color: var(--accent, #49f5e0);
    color: var(--fg, #fff);
  }
  .ps-btn-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ps-btn {
    border: 1px solid var(--border-strong, rgba(242, 232, 214, 0.18));
    background: rgba(255, 255, 255, 0.06);
    color: var(--fg, #f0ebe2);
    border-radius: 6px;
    padding: 6px 10px;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .ps-btn:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.12);
  }
  .ps-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .ps-btn-primary {
    background: rgba(221, 160, 80, 0.22);
    border-color: rgba(221, 160, 80, 0.55);
    color: #f8dca7;
  }
  .ps-btn-primary:hover:not(:disabled) {
    background: rgba(221, 160, 80, 0.34);
  }
  .ps-btn-danger {
    background: rgba(226, 85, 72, 0.16);
    border-color: rgba(226, 85, 72, 0.48);
    color: #ff9c92;
  }
  .ps-diag {
    border-radius: 6px;
    padding: 8px 10px;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 11px;
    line-height: 1.4;
    white-space: pre-wrap;
    word-break: break-word;
    border: 1px solid var(--border, rgba(242, 232, 214, 0.14));
    background: rgba(0, 0, 0, 0.38);
  }
  .ps-diag-ok {
    border-color: rgba(52, 199, 123, 0.5);
    color: #82e6b0;
    background: rgba(52, 199, 123, 0.08);
  }
  .ps-diag-err {
    border-color: rgba(226, 85, 72, 0.65);
    color: #ffaba2;
    background: rgba(226, 85, 72, 0.1);
  }
  .ps-meter-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .ps-metric {
    border: 1px solid var(--border, rgba(242, 232, 214, 0.1));
    border-radius: 6px;
    padding: 7px 8px;
    background: rgba(0, 0, 0, 0.3);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .ps-metric-label {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--fg-muted, #9a9082);
  }
  .ps-metric-val {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 14px;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
  }
  .ps-bar-track {
    height: 4px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.08);
    overflow: hidden;
  }
  .ps-bar-fill {
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, #49f5e0, #dda050);
    transition: width 140ms ease;
  }
  .ps-bar-fill-danger {
    background: #e25548;
  }
  .ps-empty {
    margin: 0;
    font-size: 11.5px;
    color: var(--fg-muted, #9a9082);
  }
  .ps-file-input {
    font-size: 11px;
    color: var(--fg-secondary, #cfc5b7);
  }
}`;

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function finiteOr(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function ensureStyleInjected(doc) {
  if (!doc || !doc.head || typeof doc.querySelector !== 'function') return;
  if (doc.querySelector(`style[${STYLE_TAG_ATTR}]`)) return;
  const style = doc.createElement('style');
  style.setAttribute(STYLE_TAG_ATTR, '1');
  style.textContent = FALLBACK_CSS;
  doc.head.appendChild(style);
}

function buildDrawerMarkup() {
  const themeOptions = Object.values(VFD_PHOSPHOR_THEMES)
    .map((t) => `<option value="${escHtml(t.id)}">${escHtml(t.label)}</option>`)
    .join('');
  const finishOptions = Object.values(VFD_CHASSIS_FINISHES)
    .map((f) => `<option value="${escHtml(f.id)}">${escHtml(f.label)}</option>`)
    .join('');
  const templateOptions = BUILT_IN_SHADER_TEMPLATES
    .map((t) => `<option value="${escHtml(t.id)}">${escHtml(t.name)}</option>`)
    .join('');
  const includeChips = STDLIB_INCLUDE_CHIPS
    .map((snippet) => `<button type="button" class="ps-chip" data-ps-insert="${escHtml(snippet)}">${escHtml(snippet.replace('#include ', ''))}</button>`)
    .join('');

  return `
    <div class="ps-header">
      <div class="ps-title-wrap">
        <h2 class="ps-title">Preset Studio &amp; Customizer</h2>
        <p class="ps-subtitle" data-ps="headerSubtitle">Public authoring, VFD optics &amp; GLSL workshop</p>
      </div>
      <button type="button" class="ps-close-btn" data-ps="closeBtn" aria-label="Close Preset Studio">×</button>
    </div>

    <div class="ps-tablist" role="tablist" aria-label="Preset Studio Sections">
      <button type="button" class="ps-tab" role="tab" data-tab="customize" aria-selected="true">Customize &amp; Variant</button>
      <button type="button" class="ps-tab" role="tab" data-tab="workshop" aria-selected="false">Shader Workshop</button>
      <button type="button" class="ps-tab" role="tab" data-tab="share" aria-selected="false">Share &amp; Optics</button>
    </div>

    <div class="ps-body">
      <section class="ps-panel" role="tabpanel" data-panel="customize" aria-label="Customize and Save Variant">
        <div class="ps-panel-inner">
          <div class="ps-card">
            <div class="ps-row">
              <strong data-ps="presetName">No Active Preset</strong>
              <span class="ps-badge ps-badge-variant" data-ps="variantBadge" hidden>User Variant</span>
            </div>
            <div class="ps-preset-meta">
              <span class="ps-badge" data-ps="presetEngine">—</span>
              <span class="ps-badge" data-ps="presetCategory">—</span>
              <span class="ps-val" data-ps="presetId">—</span>
            </div>
          </div>

          <div class="ps-card">
            <h3 class="ps-section-title">Preset Macros</h3>
            <div data-ps="macrosHost">
              <p class="ps-empty">This preset has no custom macro sliders.</p>
            </div>
          </div>

          <div class="ps-card">
            <h3 class="ps-section-title">Optical Grading</h3>
            <label class="ps-field">
              <span class="ps-row"><span class="ps-label">Exposure</span><span class="ps-val" data-ps-val="exposure">1.00</span></span>
              <input class="ps-range" type="range" min="0.40" max="1.80" step="0.02" value="1.00" data-ps-opt="exposure" />
            </label>
            <label class="ps-field">
              <span class="ps-row"><span class="ps-label">Bloom</span><span class="ps-val" data-ps-val="bloom">1.00</span></span>
              <input class="ps-range" type="range" min="0.00" max="2.00" step="0.05" value="1.00" data-ps-opt="bloom" />
            </label>
            <label class="ps-field">
              <span class="ps-row"><span class="ps-label">Contrast</span><span class="ps-val" data-ps-val="contrast">1.00</span></span>
              <input class="ps-range" type="range" min="0.50" max="1.80" step="0.02" value="1.00" data-ps-opt="contrast" />
            </label>
            <label class="ps-field">
              <span class="ps-row"><span class="ps-label">Reactivity</span><span class="ps-val" data-ps-val="reactivity">1.00</span></span>
              <input class="ps-range" type="range" min="0.25" max="2.20" step="0.05" value="1.00" data-ps-opt="reactivity" />
            </label>
          </div>

          <div class="ps-card">
            <h3 class="ps-section-title">Hardware Deck VFD &amp; Chassis</h3>
            <label class="ps-field">
              <span class="ps-label">VFD Phosphor Theme</span>
              <select class="ps-select" data-ps-opt="vfdThemeId">
                <option value="">Factory Default</option>
                ${themeOptions}
              </select>
            </label>
            <div class="ps-color-pair">
              <label class="ps-field">
                <span class="ps-label">Custom Primary Hex</span>
                <span class="ps-color-box">
                  <input class="ps-color-input" type="color" value="#49f5e0" data-ps-opt="vfdPrimaryHex" />
                  <span class="ps-val" data-ps-val="vfdPrimaryHex">#49f5e0</span>
                </span>
              </label>
              <label class="ps-field">
                <span class="ps-label">Custom Peak Hex</span>
                <span class="ps-color-box">
                  <input class="ps-color-input" type="color" value="#ff6438" data-ps-opt="vfdPeakHex" />
                  <span class="ps-val" data-ps-val="vfdPeakHex">#ff6438</span>
                </span>
              </label>
            </div>
            <label class="ps-field">
              <span class="ps-label">Chassis Finish</span>
              <select class="ps-select" data-ps-opt="chassisFinish">
                <option value="">Factory Default</option>
                ${finishOptions}
              </select>
            </label>
            <label class="ps-field">
              <span class="ps-row"><span class="ps-label">Filament Glow</span><span class="ps-val" data-ps-val="filamentGlow">0.65</span></span>
              <input class="ps-range" type="range" min="0.00" max="1.00" step="0.02" value="0.65" data-ps-opt="filamentGlow" />
            </label>
            <label class="ps-field">
              <span class="ps-row"><span class="ps-label">Anode Mesh</span><span class="ps-val" data-ps-val="meshIntensity">0.55</span></span>
              <input class="ps-range" type="range" min="0.00" max="1.00" step="0.02" value="0.55" data-ps-opt="meshIntensity" />
            </label>
          </div>

          <div class="ps-card">
            <h3 class="ps-section-title">Save / Manage Variant</h3>
            <label class="ps-field">
              <span class="ps-label">New Variant Name</span>
              <input class="ps-input" type="text" maxlength="100" placeholder="e.g. Late-Night Amber ES" data-ps="variantNameInput" />
            </label>
            <div class="ps-btn-row">
              <button type="button" class="ps-btn ps-btn-primary" data-ps="saveVariantBtn">Save as New Preset Variant</button>
              <button type="button" class="ps-btn ps-btn-danger" data-ps="deleteVariantBtn" hidden>Delete Variant</button>
              <button type="button" class="ps-btn" data-ps="resetDefaultsBtn">Reset Preset Defaults</button>
            </div>
            <div class="ps-diag" data-ps="customizeStatus" role="status" hidden></div>
          </div>
        </div>
      </section>

      <section class="ps-panel" role="tabpanel" data-panel="workshop" aria-label="Shader and SDK Workshop" hidden>
        <div class="ps-panel-inner">
          <div class="ps-card">
            <h3 class="ps-section-title">GLSL Starter Template</h3>
            <label class="ps-field">
              <span class="ps-label">Template (Stationary Camera Lock)</span>
              <select class="ps-select" data-ps="templateSelect">
                ${templateOptions}
              </select>
            </label>
            <p class="ps-empty" data-ps="templateDesc"></p>
            <div class="ps-chip-row" aria-label="GLSL Stdlib Quick Inserts">
              ${includeChips}
            </div>
          </div>

          <div class="ps-card">
            <label class="ps-field">
              <span class="ps-label">Custom Shader Preset Name</span>
              <input class="ps-input" type="text" maxlength="100" placeholder="e.g. Prism Harmonic Study" data-ps="shaderNameInput" />
            </label>
            <label class="ps-field">
              <span class="ps-label">Fragment Shader (GLSL ES 1.00 + #include &lt;sonora/...&gt;)</span>
              <textarea class="ps-textarea ps-code" spellcheck="false" data-ps="shaderEditor"></textarea>
            </label>
            <div class="ps-btn-row">
              <button type="button" class="ps-btn ps-btn-primary" data-ps="compileShaderBtn">Compile &amp; Preview</button>
              <button type="button" class="ps-btn" data-ps="saveShaderBtn">Save Custom Shader Preset</button>
            </div>
            <div class="ps-diag" data-ps="shaderDiag" role="alert" hidden></div>
          </div>
        </div>
      </section>

      <section class="ps-panel" role="tabpanel" data-panel="share" aria-label="Share and Optical Check" hidden>
        <div class="ps-panel-inner">
          <div class="ps-card">
            <h3 class="ps-section-title">Export ${escHtml(PRESET_FILE_EXT)}</h3>
            <div class="ps-btn-row">
              <button type="button" class="ps-btn ps-btn-primary" data-ps="exportBtn">Export .sonora-preset.json</button>
              <button type="button" class="ps-btn" data-ps="copyJsonBtn">Copy JSON</button>
            </div>
          </div>

          <div class="ps-card">
            <h3 class="ps-section-title">Import ${escHtml(PRESET_FILE_EXT)}</h3>
            <input class="ps-file-input" type="file" accept=".json,.sonora-preset.json,application/json" data-ps="importFileInput" aria-label="Import preset JSON file" />
            <label class="ps-field">
              <span class="ps-label">Or Paste Preset JSON</span>
              <textarea class="ps-textarea" placeholder='{"magic":"sonora-preset","schemaVersion":1,"preset":{...}}' data-ps="importPasteArea"></textarea>
            </label>
            <div class="ps-btn-row">
              <button type="button" class="ps-btn ps-btn-primary" data-ps="importJsonBtn">Import JSON</button>
            </div>
            <div class="ps-diag" data-ps="shareDiag" role="status" hidden></div>
          </div>

          <div class="ps-card">
            <div class="ps-row">
              <h3 class="ps-section-title">Optical Balance Meter</h3>
              <span class="ps-badge" data-ps="opticalStatusBadge">Waiting</span>
            </div>
            <div class="ps-meter-grid">
              <div class="ps-metric">
                <span class="ps-metric-label">Mean Luminance</span>
                <span class="ps-metric-val" data-ps-metric="meanLuma">—</span>
                <div class="ps-bar-track"><div class="ps-bar-fill" data-ps-bar="meanLuma" style="width:0%"></div></div>
              </div>
              <div class="ps-metric">
                <span class="ps-metric-label">Dynamic Range</span>
                <span class="ps-metric-val" data-ps-metric="dynamicRange">—</span>
                <div class="ps-bar-track"><div class="ps-bar-fill" data-ps-bar="dynamicRange" style="width:0%"></div></div>
              </div>
              <div class="ps-metric">
                <span class="ps-metric-label">Whiteout Clipping</span>
                <span class="ps-metric-val" data-ps-metric="clipPct">—</span>
                <div class="ps-bar-track"><div class="ps-bar-fill ps-bar-fill-danger" data-ps-bar="clipPct" style="width:0%"></div></div>
              </div>
              <div class="ps-metric">
                <span class="ps-metric-label">FPS / GPU ms</span>
                <span class="ps-metric-val" data-ps-metric="fpsGpu">—</span>
                <div class="ps-bar-track"><div class="ps-bar-fill" data-ps-bar="fps" style="width:0%"></div></div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  `;
}

export class PresetStudioController {
  constructor(options = {}) {
    this._options = options || {};
    this._doc = options.document || (typeof document !== 'undefined' ? document : null);
    this._storageOpt = options.storage !== undefined ? { storage: options.storage } : {};
    this._activePreset = options.activePreset || null;
    this._activeTab = TAB_IDS.includes(options.initialTab) ? options.initialTab : 'customize';
    this._open = false;
    this._destroyed = false;
    this._ownsRoot = false;
    this._abortCtrl = typeof AbortController === 'function' ? new AbortController() : null;
    this._cleanups = [];

    if (!this._doc) {
      this.root = null;
      return;
    }

    ensureStyleInjected(this._doc);

    if (options.root) {
      this.root = options.root;
    } else {
      const dialog = this._doc.createElement('dialog');
      dialog.className = 'ps-drawer';
      dialog.setAttribute('popover', 'manual');
      dialog.setAttribute('aria-label', 'Preset Studio and Customizer');
      dialog.innerHTML = buildDrawerMarkup();
      const target = options.mountTarget || this._doc.body || this._doc.documentElement;
      if (target && typeof target.appendChild === 'function') {
        target.appendChild(dialog);
      }
      this.root = dialog;
      this._ownsRoot = true;
    }

    this._bindEvents();
    this._loadTemplate(BUILT_IN_SHADER_TEMPLATES[0].id);
    this.setTab(this._activeTab);
    if (this._activePreset) {
      this.setActivePreset(this._activePreset);
    }
  }

  _q(selector) {
    return this.root && typeof this.root.querySelector === 'function'
      ? this.root.querySelector(selector)
      : null;
  }

  _qa(selector) {
    return this.root && typeof this.root.querySelectorAll === 'function'
      ? Array.from(this.root.querySelectorAll(selector))
      : [];
  }

  _listen(target, type, handler, opts) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, handler, opts);
    this._cleanups.push(() => {
      if (typeof target.removeEventListener === 'function') {
        target.removeEventListener(type, handler, opts);
      }
    });
  }

  _emitToast(msg) {
    if (typeof this._options.onToast === 'function') {
      this._options.onToast(msg);
    }
  }

  _setDiag(selector, text, isError = false, role = null) {
    const el = this._q(selector);
    if (!el) return;
    if (!text) {
      el.hidden = true;
      el.textContent = '';
      el.className = 'ps-diag';
      return;
    }
    el.hidden = false;
    if (role) el.setAttribute('role', role);
    el.className = `ps-diag ${isError ? 'ps-diag-err' : 'ps-diag-ok'}`;
    el.textContent = text;
  }

  _bindEvents() {
    if (!this.root) return;

    const closeBtn = this._q('[data-ps="closeBtn"]');
    this._listen(closeBtn, 'click', () => this.close());

    // Escape key closes non-modal popover="manual" drawer cleanly.
    this._listen(this._doc, 'keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen()) {
        this.close();
      }
    });

    // Tab clicks & keyboard navigation (ArrowLeft / ArrowRight / Home / End).
    const tabs = this._qa('.ps-tab[role="tab"]');
    tabs.forEach((tab, idx) => {
      this._listen(tab, 'click', () => {
        const tid = tab.getAttribute('data-tab');
        if (tid) this.setTab(tid);
      });
      this._listen(tab, 'keydown', (e) => {
        let nextIdx = -1;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = tabs.length - 1;
        if (nextIdx >= 0) {
          e.preventDefault();
          const nextTab = tabs[nextIdx];
          const tid = nextTab.getAttribute('data-tab');
          if (tid) this.setTab(tid);
          if (typeof nextTab.focus === 'function') nextTab.focus();
        }
      });
    });

    // Optical grading & VFD controls
    for (const ctrl of this._qa('[data-ps-opt]')) {
      const eventName = ctrl.tagName === 'SELECT' ? 'change' : 'input';
      this._listen(ctrl, eventName, () => this._handleOpticalInput(ctrl));
    }

    // Variant buttons
    this._listen(this._q('[data-ps="saveVariantBtn"]'), 'click', () => this._handleSaveVariant());
    this._listen(this._q('[data-ps="deleteVariantBtn"]'), 'click', () => this._handleDeleteVariant());
    this._listen(this._q('[data-ps="resetDefaultsBtn"]'), 'click', () => this._handleResetDefaults());

    // Workshop template selector & include chips
    const tplSelect = this._q('[data-ps="templateSelect"]');
    this._listen(tplSelect, 'change', () => {
      if (tplSelect) this._loadTemplate(tplSelect.value);
    });
    for (const chip of this._qa('[data-ps-insert]')) {
      this._listen(chip, 'click', () => this._insertIntoEditor(chip.getAttribute('data-ps-insert') || ''));
    }

    // Tab inserts 2 spaces inside GLSL editor
    const editor = this._q('[data-ps="shaderEditor"]');
    this._listen(editor, 'keydown', (e) => {
      if (e.key === 'Tab' && editor) {
        e.preventDefault();
        const start = editor.selectionStart ?? editor.value.length;
        const end = editor.selectionEnd ?? start;
        editor.value = `${editor.value.slice(0, start)}  ${editor.value.slice(end)}`;
        editor.selectionStart = editor.selectionEnd = start + 2;
      }
    });

    this._listen(this._q('[data-ps="compileShaderBtn"]'), 'click', () => this._handleCompileShader());
    this._listen(this._q('[data-ps="saveShaderBtn"]'), 'click', () => this._handleSaveShaderPreset());

    // Share & Import controls
    this._listen(this._q('[data-ps="exportBtn"]'), 'click', () => this._handleExportJson(false));
    this._listen(this._q('[data-ps="copyJsonBtn"]'), 'click', () => this._handleExportJson(true));
    this._listen(this._q('[data-ps="importJsonBtn"]'), 'click', () => {
      const paste = this._q('[data-ps="importPasteArea"]');
      this._handleImportRaw(paste ? paste.value : '');
    });
    const fileInput = this._q('[data-ps="importFileInput"]');
    this._listen(fileInput, 'change', () => {
      const file = fileInput && fileInput.files ? fileInput.files[0] : null;
      if (!file) return;
      if (typeof FileReader === 'function') {
        const reader = new FileReader();
        reader.onload = () => {
          const text = String(reader.result || '');
          const paste = this._q('[data-ps="importPasteArea"]');
          if (paste) paste.value = text;
          this._handleImportRaw(text);
        };
        reader.readAsText(file);
      } else if (typeof file.text === 'function') {
        file.text().then((text) => {
          const paste = this._q('[data-ps="importPasteArea"]');
          if (paste) paste.value = text;
          this._handleImportRaw(text);
        }).catch(() => {
          this._setDiag('[data-ps="shareDiag"]', 'Failed to read selected file.', true, 'alert');
        });
      }
    });
  }

  _handleOpticalInput(ctrl) {
    const key = ctrl.getAttribute('data-ps-opt');
    if (!key) return;
    const raw = ctrl.value;
    let partial = {};

    if (key === 'vfdThemeId') {
      partial = { vfdThemeId: raw || null };
      if (raw && VFD_PHOSPHOR_THEMES[raw]) {
        const t = VFD_PHOSPHOR_THEMES[raw];
        partial.vfdPrimaryHex = null;
        partial.vfdPeakHex = null;
        const pPick = this._q('[data-ps-opt="vfdPrimaryHex"]');
        const kPick = this._q('[data-ps-opt="vfdPeakHex"]');
        const pVal = this._q('[data-ps-val="vfdPrimaryHex"]');
        const kVal = this._q('[data-ps-val="vfdPeakHex"]');
        if (pPick) pPick.value = t.primary;
        if (kPick) kPick.value = t.peak;
        if (pVal) pVal.textContent = t.primary;
        if (kVal) kVal.textContent = t.peak;
      }
    } else if (key === 'chassisFinish') {
      partial = { chassisFinish: raw || null };
    } else if (key === 'vfdPrimaryHex' || key === 'vfdPeakHex') {
      partial = { [key]: raw };
      const valEl = this._q(`[data-ps-val="${key}"]`);
      if (valEl) valEl.textContent = raw;
    } else {
      const num = finiteOr(raw, 1.0);
      partial = { [key]: num };
      const valEl = this._q(`[data-ps-val="${key}"]`);
      if (valEl) valEl.textContent = num.toFixed(2);
    }

    const pid = this._activePreset?.id;
    if (!pid) return;
    const merged = setPresetOpticalOverrides(pid, partial, this._storageOpt);
    if (typeof this._options.onOverridesChange === 'function') {
      this._options.onOverridesChange(pid, merged);
    }
  }

  _getMacrosForPreset(presetId) {
    if (!presetId) return [];
    if (typeof this._options.getActivePresetMacros === 'function') {
      const custom = this._options.getActivePresetMacros(presetId);
      if (Array.isArray(custom) && custom.length) return custom;
    }
    const builtIn = getPresetMacros(presetId);
    if (builtIn && builtIn.length) return builtIn;
    const baseId = this._activePreset?.basePresetId;
    if (baseId) {
      const baseBuiltIn = getPresetMacros(baseId);
      if (baseBuiltIn && baseBuiltIn.length) return baseBuiltIn;
    }
    const sdkMacros = getSdkMacrosForPreset(presetId);
    if (sdkMacros && sdkMacros.length) return sdkMacros;
    if (Array.isArray(this._activePreset?.macros) && this._activePreset.macros.length) {
      return this._activePreset.macros;
    }
    return [];
  }

  _renderMacros(presetId, savedOverrides) {
    const host = this._q('[data-ps="macrosHost"]');
    if (!host) return;
    const defs = this._getMacrosForPreset(presetId);
    if (!defs.length) {
      host.innerHTML = '<p class="ps-empty">This preset has no custom macro sliders.</p>';
      return;
    }

    const liveVals = getMacroValues(presetId);
    const savedMacros = savedOverrides?.macros || {};

    host.innerHTML = defs.map((m) => {
      const current = finiteOr(
        Object.prototype.hasOwnProperty.call(savedMacros, m.id) ? savedMacros[m.id] : liveVals[m.id],
        m.default
      );
      const unit = m.unit ? ` ${escHtml(m.unit)}` : '';
      return `
        <label class="ps-field">
          <span class="ps-row">
            <span class="ps-label">${escHtml(m.label)}</span>
            <span class="ps-val" data-ps-macro-val="${escHtml(m.id)}">${current.toFixed(2)}${unit}</span>
          </span>
          <input class="ps-range" type="range"
            min="${escHtml(m.min)}" max="${escHtml(m.max)}" step="${escHtml(m.step || 0.05)}"
            value="${escHtml(current)}" data-ps-macro="${escHtml(m.id)}" />
        </label>
      `;
    }).join('');

    for (const input of host.querySelectorAll('[data-ps-macro]')) {
      const macroId = input.getAttribute('data-ps-macro');
      const desc = defs.find((d) => d.id === macroId);
      this._listen(input, 'input', () => {
        const val = finiteOr(input.value, desc ? desc.default : 1.0);
        const valEl = host.querySelector(`[data-ps-macro-val="${macroId}"]`);
        if (valEl) {
          const unit = desc?.unit ? ` ${desc.unit}` : '';
          valEl.textContent = `${val.toFixed(2)}${unit}`;
        }
        setMacroValue(presetId, macroId, val);
        const merged = setPresetOpticalOverrides(presetId, { macros: { [macroId]: val } }, this._storageOpt);
        if (typeof this._options.onMacroChange === 'function') {
          this._options.onMacroChange(presetId, macroId, val);
        }
        if (typeof this._options.onOverridesChange === 'function') {
          this._options.onOverridesChange(presetId, merged);
        }
      });
    }
  }

  _syncOpticalControls(ov) {
    const resolvedTheme = resolveVfdTheme(ov.vfdThemeId || 'futaba-cyan', {
      primaryHex: ov.vfdPrimaryHex,
      peakHex: ov.vfdPeakHex,
      filamentGlow: ov.filamentGlow,
      meshIntensity: ov.meshIntensity,
    });
    const setNum = (key, val) => {
      const el = this._q(`[data-ps-opt="${key}"]`);
      const readout = this._q(`[data-ps-val="${key}"]`);
      const n = finiteOr(val, 1.0);
      if (el) el.value = String(n);
      if (readout) readout.textContent = n.toFixed(2);
    };
    setNum('exposure', ov.exposure);
    setNum('bloom', ov.bloom);
    setNum('contrast', ov.contrast);
    setNum('reactivity', ov.reactivity);
    setNum('filamentGlow', ov.filamentGlow);
    setNum('meshIntensity', ov.meshIntensity);

    const themeSel = this._q('[data-ps-opt="vfdThemeId"]');
    if (themeSel) themeSel.value = ov.vfdThemeId || '';
    const finishSel = this._q('[data-ps-opt="chassisFinish"]');
    if (finishSel) finishSel.value = ov.chassisFinish || '';

    const pPick = this._q('[data-ps-opt="vfdPrimaryHex"]');
    const pVal = this._q('[data-ps-val="vfdPrimaryHex"]');
    if (pPick) pPick.value = resolvedTheme.primary;
    if (pVal) pVal.textContent = resolvedTheme.primary;

    const kPick = this._q('[data-ps-opt="vfdPeakHex"]');
    const kVal = this._q('[data-ps-val="vfdPeakHex"]');
    if (kPick) kPick.value = resolvedTheme.peak;
    if (kVal) kVal.textContent = resolvedTheme.peak;
  }

  _handleSaveVariant() {
    if (!this._activePreset) {
      this._setDiag('[data-ps="customizeStatus"]', 'Select a preset before saving a variant.', true, 'alert');
      return;
    }
    const nameInput = this._q('[data-ps="variantNameInput"]');
    const customName = (nameInput?.value || '').trim() || `${this._activePreset.name} Variant`;
    const pid = this._activePreset.id;
    const overrides = getPresetOpticalOverrides(pid, this._storageOpt);
    const engine = ['cinema3d', 'webgl', 'canvas'].includes(this._activePreset.engine)
      ? this._activePreset.engine
      : 'canvas';
    const res = saveUserPresetVariant({
      name: customName,
      basePresetId: this._activePreset.basePresetId || pid,
      engine,
      category: this._activePreset.category || 'Custom Variants',
      tag: `Custom variant of ${this._activePreset.name}`,
      accent: overrides.vfdPrimaryHex || this._activePreset.accent || '#49f5e0',
      canvasMode: this._activePreset.canvasMode || null,
      cinemaMode: this._activePreset.cinemaMode || null,
      shaderMode: this._activePreset.shaderMode || null,
      macros: this._getMacrosForPreset(pid),
      opticalOverrides: overrides,
      fragmentShader: this._activePreset.fragmentShader || null,
    }, this._storageOpt);

    if (!res.ok) {
      this._setDiag('[data-ps="customizeStatus"]', res.errors.join('\n'), true, 'alert');
      return;
    }
    if (nameInput) nameInput.value = '';
    setPresetOpticalOverrides(res.preset.id, overrides, this._storageOpt);
    this._setDiag('[data-ps="customizeStatus"]', `Saved variant "${res.preset.name}".`, false, 'status');
    this._emitToast(`Saved preset variant "${res.preset.name}"`);
    if (typeof this._options.onSaveVariant === 'function') {
      this._options.onSaveVariant(res.preset);
    }
  }

  _handleDeleteVariant() {
    if (!this._activePreset || !this._activePreset.isUserVariant) return;
    const deletedId = this._activePreset.id;
    const deletedName = this._activePreset.name;
    const removed = deleteUserPresetVariant(deletedId, this._storageOpt);
    if (!removed) {
      this._setDiag('[data-ps="customizeStatus"]', 'Variant was not found in saved list.', true, 'alert');
      return;
    }
    resetPresetOpticalOverrides(deletedId, this._storageOpt);
    this._setDiag('[data-ps="customizeStatus"]', `Deleted variant "${deletedName}".`, false, 'status');
    this._emitToast(`Deleted variant "${deletedName}"`);
    if (typeof this._options.onDeleteVariant === 'function') {
      this._options.onDeleteVariant(deletedId);
    }
  }

  _handleResetDefaults() {
    const pid = this._activePreset?.id;
    if (!pid) return;
    const resetOv = resetPresetOpticalOverrides(pid, this._storageOpt);
    resetPresetMacros(pid);
    this._syncOpticalControls(resetOv);
    this._renderMacros(pid, resetOv);
    this._setDiag('[data-ps="customizeStatus"]', 'Reset optical, VFD, and macro overrides to defaults.', false, 'status');
    if (typeof this._options.onOverridesChange === 'function') {
      this._options.onOverridesChange(pid, resetOv);
    }
  }

  _loadTemplate(templateId) {
    const tpl = BUILT_IN_SHADER_TEMPLATES.find((t) => t.id === templateId) || BUILT_IN_SHADER_TEMPLATES[0];
    if (!tpl) return;
    const editor = this._q('[data-ps="shaderEditor"]');
    const desc = this._q('[data-ps="templateDesc"]');
    const nameInput = this._q('[data-ps="shaderNameInput"]');
    if (editor) editor.value = tpl.fragmentShader;
    if (desc) desc.textContent = tpl.desc;
    if (nameInput && !nameInput.value.trim()) nameInput.value = `${tpl.name} Custom`;
    this._setDiag('[data-ps="shaderDiag"]', '', false);
  }

  _insertIntoEditor(snippet) {
    const editor = this._q('[data-ps="shaderEditor"]');
    if (!editor || !snippet) return;
    const line = `${snippet}\n`;
    const start = editor.selectionStart ?? editor.value.length;
    const end = editor.selectionEnd ?? start;
    editor.value = `${editor.value.slice(0, start)}${line}${editor.value.slice(end)}`;
    editor.selectionStart = editor.selectionEnd = start + line.length;
    if (typeof editor.focus === 'function') editor.focus();
  }

  async _handleCompileShader() {
    const editor = this._q('[data-ps="shaderEditor"]');
    const nameInput = this._q('[data-ps="shaderNameInput"]');
    const source = editor ? editor.value : '';
    const name = (nameInput?.value || '').trim() || 'Custom Shader Preview';

    const validation = validateGlslSource(source);
    if (!validation.ok) {
      this._setDiag('[data-ps="shaderDiag"]', validation.errors.join('\n'), true, 'alert');
      return;
    }

    let linkedCode = validation.linkedCode || '';
    if (!linkedCode) {
      try {
        linkedCode = linkSonoraGlsl(source);
      } catch (err) {
        this._setDiag('[data-ps="shaderDiag"]', err && err.message ? err.message : 'Shader link failed.', true, 'alert');
        return;
      }
    }

    if (typeof this._options.onCompileShader === 'function') {
      try {
        const res = await this._options.onCompileShader({
          id: this._activePreset?.id || 'ps-preview',
          name,
          fragmentShader: source,
          source,
          linkedCode,
        });
        if (res && res.ok === false) {
          const msg = res.log
            ? formatShaderCompileError(null, res.log, linkedCode)
            : (res.error || 'Shader compilation failed.');
          this._setDiag('[data-ps="shaderDiag"]', msg, true, 'alert');
          return;
        }
      } catch (err) {
        const msg = err && err.message ? err.message : 'Shader preview failed.';
        this._setDiag('[data-ps="shaderDiag"]', msg, true, 'alert');
        return;
      }
    }

    const warnNote = validation.warnings.length ? `\nWarnings: ${validation.warnings.join('; ')}` : '';
    this._setDiag('[data-ps="shaderDiag"]', `Shader linked & validated cleanly.${warnNote}`, false, 'status');
  }

  _handleSaveShaderPreset() {
    const editor = this._q('[data-ps="shaderEditor"]');
    const nameInput = this._q('[data-ps="shaderNameInput"]');
    const source = editor ? editor.value : '';
    const name = (nameInput?.value || '').trim() || 'Custom GLSL Shader';

    const res = saveUserPresetVariant({
      name,
      engine: 'webgl',
      category: 'Custom Shaders',
      tag: 'User GLSL fragment shader',
      accent: '#49f5e0',
      fragmentShader: source,
    }, this._storageOpt);

    if (!res.ok) {
      this._setDiag('[data-ps="shaderDiag"]', res.errors.join('\n'), true, 'alert');
      return;
    }
    this._setDiag('[data-ps="shaderDiag"]', `Saved custom shader preset "${res.preset.name}".`, false, 'status');
    this._emitToast(`Saved custom shader "${res.preset.name}"`);
    if (typeof this._options.onSaveVariant === 'function') {
      this._options.onSaveVariant(res.preset);
    }
    if (typeof this._options.onApplyPreset === 'function') {
      this._options.onApplyPreset(res.preset);
    }
  }

  _handleExportJson(copyOnly) {
    if (!this._activePreset) {
      this._setDiag('[data-ps="shareDiag"]', 'Select a preset before exporting.', true, 'alert');
      return;
    }
    let json = '';
    try {
      json = exportPresetJson({
        ...this._activePreset,
        engine: ['cinema3d', 'webgl', 'canvas'].includes(this._activePreset.engine)
          ? this._activePreset.engine
          : 'canvas',
        opticalOverrides: getPresetOpticalOverrides(this._activePreset.id, this._storageOpt),
      }, this._storageOpt);
    } catch (err) {
      this._setDiag('[data-ps="shareDiag"]', err && err.message ? err.message : 'Export failed.', true, 'alert');
      return;
    }

    const paste = this._q('[data-ps="importPasteArea"]');
    if (paste) paste.value = json;

    if (copyOnly) {
      const clip = typeof navigator !== 'undefined' ? navigator.clipboard : null;
      if (clip && typeof clip.writeText === 'function') {
        clip.writeText(json).then(
          () => this._setDiag('[data-ps="shareDiag"]', 'Copied preset JSON to clipboard.', false, 'status'),
          () => this._setDiag('[data-ps="shareDiag"]', 'JSON populated above (clipboard permission denied).', false, 'status')
        );
      } else {
        this._setDiag('[data-ps="shareDiag"]', 'JSON populated above (copy manually).', false, 'status');
      }
      return;
    }

    if (typeof Blob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && this._doc) {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = this._doc.createElement('a');
      const slug = String(this._activePreset.id || 'sonora-preset').replace(/[^a-zA-Z0-9._-]+/g, '-');
      a.href = url;
      a.download = `${slug}${PRESET_FILE_EXT}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this._setDiag('[data-ps="shareDiag"]', `Exported ${slug}${PRESET_FILE_EXT}.`, false, 'status');
    } else {
      this._setDiag('[data-ps="shareDiag"]', 'Preset JSON generated in box above.', false, 'status');
    }
  }

  _handleImportRaw(rawJson) {
    const res = importPresetJson(rawJson, this._storageOpt);
    if (!res.ok) {
      this._setDiag('[data-ps="shareDiag"]', res.errors.join('\n'), true, 'alert');
      return;
    }
    const warnNote = res.warnings.length ? `\nWarnings: ${res.warnings.join('; ')}` : '';
    this._setDiag('[data-ps="shareDiag"]', `Imported "${res.preset.name}".${warnNote}`, false, 'status');
    this._emitToast(`Imported preset "${res.preset.name}"`);
    this.setActivePreset(res.preset);
    if (typeof this._options.onSaveVariant === 'function') {
      this._options.onSaveVariant(res.preset);
    }
    if (typeof this._options.onApplyPreset === 'function') {
      this._options.onApplyPreset(res.preset);
    }
  }

  // -------------------------------------------------------------------------
  // Public Controller API
  // -------------------------------------------------------------------------

  open(tabId) {
    if (this._destroyed || !this.root) return this;
    if (tabId) this.setTab(tabId);
    if (!this._open) {
      if (typeof this.root.showPopover === 'function' && this.root.hasAttribute('popover')) {
        try {
          this.root.showPopover();
        } catch {
          this.root.setAttribute('open', '');
        }
      } else if (typeof this.root.show === 'function') {
        try {
          this.root.show();
        } catch {
          this.root.setAttribute('open', '');
        }
      } else {
        this.root.setAttribute('open', '');
      }
      this.root.classList.add('ps-open');
      this._open = true;
      if (typeof this._options.onOpen === 'function') this._options.onOpen();
    }
    return this;
  }

  close() {
    if (!this.root || !this._open) return this;
    if (typeof this.root.hidePopover === 'function' && this.root.hasAttribute('popover')) {
      try {
        this.root.hidePopover();
      } catch {
        this.root.removeAttribute('open');
      }
    } else if (typeof this.root.close === 'function') {
      try {
        this.root.close();
      } catch {
        this.root.removeAttribute('open');
      }
    } else {
      this.root.removeAttribute('open');
    }
    this.root.classList.remove('ps-open');
    this._open = false;
    if (typeof this._options.onClose === 'function') this._options.onClose();
    return this;
  }

  toggle(tabId) {
    return this.isOpen() ? this.close() : this.open(tabId);
  }

  isOpen() {
    return this._open;
  }

  setTab(tabId) {
    const target = TAB_IDS.includes(tabId) ? tabId : 'customize';
    this._activeTab = target;
    if (!this.root) return this;
    for (const tab of this._qa('.ps-tab[role="tab"]')) {
      const selected = tab.getAttribute('data-tab') === target;
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
      tab.setAttribute('tabindex', selected ? '0' : '-1');
    }
    for (const panel of this._qa('.ps-panel[role="tabpanel"]')) {
      const active = panel.getAttribute('data-panel') === target;
      panel.hidden = !active;
    }
    return this;
  }

  setActivePreset(preset) {
    this._activePreset = preset && typeof preset === 'object' ? preset : null;
    if (!this.root) return this;

    const nameEl = this._q('[data-ps="presetName"]');
    const engineEl = this._q('[data-ps="presetEngine"]');
    const catEl = this._q('[data-ps="presetCategory"]');
    const idEl = this._q('[data-ps="presetId"]');
    const subtitleEl = this._q('[data-ps="headerSubtitle"]');
    const variantBadge = this._q('[data-ps="variantBadge"]');
    const deleteBtn = this._q('[data-ps="deleteVariantBtn"]');
    const nameInput = this._q('[data-ps="variantNameInput"]');

    if (!this._activePreset) {
      if (nameEl) nameEl.textContent = 'No Active Preset';
      if (engineEl) engineEl.textContent = '—';
      if (catEl) catEl.textContent = '—';
      if (idEl) idEl.textContent = '—';
      if (subtitleEl) subtitleEl.textContent = 'Public authoring, VFD optics & GLSL workshop';
      if (variantBadge) variantBadge.hidden = true;
      if (deleteBtn) deleteBtn.hidden = true;
      this._renderMacros(null, null);
      return this;
    }

    const p = this._activePreset;
    if (nameEl) nameEl.textContent = p.name || p.id || 'Unnamed Preset';
    if (engineEl) engineEl.textContent = p.engine || 'canvas';
    if (catEl) catEl.textContent = p.category || 'Studio';
    if (idEl) idEl.textContent = p.id || '—';
    if (subtitleEl) subtitleEl.textContent = p.name ? `Editing: ${p.name}` : 'Preset Studio';
    const isVariant = Boolean(p.isUserVariant);
    if (variantBadge) variantBadge.hidden = !isVariant;
    if (deleteBtn) deleteBtn.hidden = !isVariant;
    if (nameInput && !nameInput.value.trim()) {
      nameInput.placeholder = `${p.name || 'Preset'} Custom`;
    }

    const overrides = getPresetOpticalOverrides(p.id, this._storageOpt);
    this._syncOpticalControls(overrides);
    this._renderMacros(p.id, overrides);
    if (p.fragmentShader) {
      const editor = this._q('[data-ps="shaderEditor"]');
      if (editor) editor.value = p.fragmentShader;
    }
    this._setDiag('[data-ps="customizeStatus"]', '', false);
    return this;
  }

  updateOpticalMetrics(metrics) {
    if (!this.root || !metrics || typeof metrics !== 'object') return this;
    const meanLuma = Number.isFinite(metrics.meanLuminance ?? metrics.meanLuma)
      ? Math.max(0, Math.min(1, Number(metrics.meanLuminance ?? metrics.meanLuma)))
      : null;
    const dynRange = Number.isFinite(metrics.dynamicRange)
      ? Math.max(0, Math.min(1, Number(metrics.dynamicRange)))
      : null;
    const clipPct = Number.isFinite(metrics.whiteoutClipPct ?? metrics.clipPct)
      ? Math.max(0, Math.min(100, Number(metrics.whiteoutClipPct ?? metrics.clipPct)))
      : null;
    const fps = Number.isFinite(metrics.fps) ? Math.max(0, Number(metrics.fps)) : null;
    const gpuMs = Number.isFinite(metrics.gpuMs) ? Math.max(0, Number(metrics.gpuMs)) : null;

    const lumaEl = this._q('[data-ps-metric="meanLuma"]');
    const lumaBar = this._q('[data-ps-bar="meanLuma"]');
    if (lumaEl) lumaEl.textContent = meanLuma !== null ? meanLuma.toFixed(3) : '—';
    if (lumaBar) lumaBar.style.width = `${meanLuma !== null ? Math.round(meanLuma * 100) : 0}%`;

    const drEl = this._q('[data-ps-metric="dynamicRange"]');
    const drBar = this._q('[data-ps-bar="dynamicRange"]');
    if (drEl) drEl.textContent = dynRange !== null ? dynRange.toFixed(3) : '—';
    if (drBar) drBar.style.width = `${dynRange !== null ? Math.round(dynRange * 100) : 0}%`;

    const clipEl = this._q('[data-ps-metric="clipPct"]');
    const clipBar = this._q('[data-ps-bar="clipPct"]');
    if (clipEl) clipEl.textContent = clipPct !== null ? `${clipPct.toFixed(1)}%` : '—';
    if (clipBar) clipBar.style.width = `${clipPct !== null ? Math.min(100, clipPct * 4) : 0}%`;

    const fgEl = this._q('[data-ps-metric="fpsGpu"]');
    const fpsBar = this._q('[data-ps-bar="fps"]');
    if (fgEl) {
      const fTxt = fps !== null ? `${Math.round(fps)} FPS` : '—';
      const gTxt = gpuMs !== null ? `${gpuMs.toFixed(1)} ms` : '—';
      fgEl.textContent = `${fTxt} / ${gTxt}`;
    }
    if (fpsBar) fpsBar.style.width = `${fps !== null ? Math.min(100, Math.round((fps / 120) * 100)) : 0}%`;

    const badge = this._q('[data-ps="opticalStatusBadge"]');
    if (badge) {
      if (clipPct !== null && clipPct > 8) {
        badge.textContent = 'Hot Highlights';
      } else if (meanLuma !== null && meanLuma < 0.04) {
        badge.textContent = 'Dim';
      } else if (meanLuma !== null || dynRange !== null) {
        badge.textContent = 'Balanced';
      } else {
        badge.textContent = 'Waiting';
      }
    }
    return this;
  }

  destroy() {
    if (this._destroyed) return;
    this.close();
    this._destroyed = true;
    for (const fn of this._cleanups) {
      try {
        fn();
      } catch {
        // Ignore teardown errors.
      }
    }
    this._cleanups.length = 0;
    if (this._abortCtrl) this._abortCtrl.abort();
    if (this._ownsRoot && this.root && typeof this.root.remove === 'function') {
      this.root.remove();
    }
    this.root = null;
  }
}

export function createPresetStudio(options = {}) {
  return new PresetStudioController(options);
}
