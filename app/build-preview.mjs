// Sonora — Zero-Dependency Standalone HTML Bundler
// Modes:
//   node app/build-preview.mjs                 -> Studio Standalone (sonora-standalone.html, excludes archive)
//   node app/build-preview.mjs --full-archive  -> Full Archive Standalone (sonora-standalone-full.html)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rendererDir = path.join(__dirname, 'renderer');
const projectRoot = path.resolve(__dirname, '..');
const fullArchive = process.argv.includes('--full-archive');
const outHtmlPath = path.resolve(
  projectRoot,
  fullArchive ? 'sonora-standalone-full.html' : 'sonora-standalone.html'
);

const threeBuildDir = path.resolve(projectRoot, 'node_modules/three/build');
const threeModulePath = fs.existsSync(path.join(threeBuildDir, 'three.module.min.js'))
  ? path.join(threeBuildDir, 'three.module.min.js')
  : path.join(threeBuildDir, 'three.module.js');
const threeCorePath = fs.existsSync(path.join(threeBuildDir, 'three.core.min.js'))
  ? path.join(threeBuildDir, 'three.core.min.js')
  : path.join(threeBuildDir, 'three.core.js');

const indexHtml = fs.readFileSync(path.join(rendererDir, 'index.html'), 'utf8');
const stylesCss = fs.readFileSync(path.join(rendererDir, 'styles.css'), 'utf8');

const visited = new Set();
const orderedFiles = [];
const archiveLoaderAbs = path.resolve(rendererDir, 'archive-loader.js');

const REGEX_PREV_KEYWORDS = new Set([
  'return', 'throw', 'case', 'delete', 'void', 'typeof', 'yield',
  'await', 'in', 'instanceof', 'of', 'new', 'else', 'do',
]);
const COND_PAREN_KEYWORDS = new Set(['if', 'while', 'for', 'with']);

function isIdentStart(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$';
}
function isIdentPart(ch) {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

const GLSL_USER_MARKER = '/*__SONORA_USER_GLSL__*/';
const GLSL_MARKER_RE = /#version 300 es|gl_FragColor|gl_Position|void main|uniform |varying |highp |mediump |#ifdef GL_|vec3 |vec4 |layout\(/;
const GLSL_PREPROC_RE = /^\s*#(?:version|ifdef|ifndef|if|elif|else|endif|define|undef|extension|pragma|error|line)\b/;

function isGlslTemplateChunk(rawContent) {
  return GLSL_MARKER_RE.test(rawContent);
}

/**
 * Minifies static GLSL chunks inside JS template literals:
 * - Preserves /*__SONORA_USER_GLSL__*\/ verbatim using a unique placeholder during comment stripping
 * - Strips all other // and /* ... *\/ comments in a single pass
 * - Trims horizontal indentation/trailing spaces, drops empty lines, collapses [ \t]{2,} -> ' '
 * - Preserves #version 300 es at index 0 (zero leading whitespace) and keeps every preprocessor
 *   directive on its own line; preserves boundary whitespace/newlines next to ${...} interpolations
 */
function minifyGlslTemplateLiteral(rawContent, { hasPrevExpr = false, hasNextExpr = false } = {}) {
  if (!rawContent) return '';
  const normalized = rawContent.replace(/\r\n?/g, '\n');

  let placeholder = '__SONORA_KEEP_USER_GLSL_MARKER__';
  while (normalized.includes(placeholder)) {
    placeholder += '_X';
  }
  const hadUserMarker = normalized.includes(GLSL_USER_MARKER);

  const stripped = normalized.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) => {
    if (m === GLSL_USER_MARKER) return placeholder;
    if (m.startsWith('//')) return '';
    return m.includes('\n') ? '\n' : ' ';
  });

  const rawLines = stripped.split('\n');
  const lines = [];
  for (let idx = 0; idx < rawLines.length; idx++) {
    let line = rawLines[idx];
    const isFirst = idx === 0;
    const isLast = idx === rawLines.length - 1;
    const keepLeadSpace = hasPrevExpr && isFirst && /^[ \t]/.test(line);
    const keepTrailSpace = hasNextExpr && isLast && /[ \t]$/.test(line);
    line = line.replace(/^[ \t]+|[ \t]+$/g, '');
    if (!line) {
      if ((keepLeadSpace || keepTrailSpace) && lines.length === 0 && rawLines.length === 1) {
        lines.push(' ');
      }
      continue;
    }
    line = line.replace(/[ \t]{2,}/g, ' ');
    if (keepLeadSpace && !GLSL_PREPROC_RE.test(line)) {
      line = ' ' + line;
    }
    if (keepTrailSpace) {
      line = line + ' ';
    }
    lines.push(line);
  }

  let out = lines.join('\n');
  if (out) {
    const firstLine = lines[0];
    const lastLine = lines[lines.length - 1];
    const startsWithVersion = /^\s*#version\b/.test(firstLine);

    if (!startsWithVersion) {
      const rawStartsWithNl = /^[ \t]*\n/.test(stripped);
      if (
        rawStartsWithNl
        && (hasPrevExpr || GLSL_PREPROC_RE.test(firstLine) || firstLine.includes(placeholder))
      ) {
        out = '\n' + out;
      }
    } else {
      out = out.replace(/^\s+/, '');
    }

    const rawEndsWithNl = /\n[ \t]*$/.test(stripped);
    if (rawEndsWithNl && (hasNextExpr || GLSL_PREPROC_RE.test(lastLine))) {
      out = out + '\n';
    }
  } else {
    if ((hasPrevExpr || hasNextExpr) && normalized.includes('\n')) {
      out = '\n';
    } else if (hasPrevExpr && hasNextExpr && /[ \t]/.test(normalized)) {
      out = ' ';
    }
  }

  if (hadUserMarker) {
    out = out.replaceAll(placeholder, GLSL_USER_MARKER);
  }
  return out;
}

/**
 * Lexer-safe JS compactor: tracks single/double strings, nested template literals (${...}),
 * regex literals vs division, single/block comments, preserves ALL ASI-significant newlines,
 * strips comments, horizontal indentation/runs, and empty lines.
 */
function compactJsLexerSafe(code) {
  const len = code.length;
  const out = [];
  let i = 0;

  // Mode stack: 'code' or 'template'
  // For 'code' entries inside template `${...}`, track braceDepth and whether the template is GLSL.
  const templateBraceStack = [];
  const templateIsGlslStack = [];
  const parenCondStack = [];
  let braceDepth = 0;
  let canStartRegex = true;
  let lastWord = '';
  let lineHasCode = false;
  let pendingSpace = false;

  const emitNewline = () => {
    pendingSpace = false;
    if (lineHasCode) {
      out.push('\n');
      lineHasCode = false;
    }
  };

  const emitCodeText = (str) => {
    if (!str) return;
    if (pendingSpace && lineHasCode) {
      out.push(' ');
    }
    pendingSpace = false;
    out.push(str);
    lineHasCode = true;
  };

  while (i < len) {
    const ch = code[i];
    const next = i + 1 < len ? code[i + 1] : '';

    // Horizontal whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\f' || ch === '\v') {
      if (lineHasCode) pendingSpace = true;
      i++;
      continue;
    }

    // Newline (preserved for ASI)
    if (ch === '\n') {
      emitNewline();
      i++;
      continue;
    }

    // Single-line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && code[i] !== '\n') i++;
      continue;
    }

    // Multi-line block comment
    if (ch === '/' && next === '*') {
      let hasNl = false;
      i += 2;
      while (i < len) {
        if (code[i] === '\n') hasNl = true;
        if (code[i] === '*' && code[i + 1] === '/') {
          i += 2;
          break;
        }
        i++;
      }
      if (hasNl) emitNewline();
      else if (lineHasCode) pendingSpace = true;
      continue;
    }

    // Single or double quoted string
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let start = i;
      i++;
      while (i < len) {
        const sc = code[i];
        if (sc === '\\') {
          i += 2;
          continue;
        }
        if (sc === quote) {
          i++;
          break;
        }
        i++;
      }
      emitCodeText(code.slice(start, i));
      canStartRegex = false;
      lastWord = '';
      continue;
    }

    // Template literal (supports nested ${...})
    if (ch === '`') {
      const start = i;
      i++;
      while (i < len) {
        const tc = code[i];
        if (tc === '\\') {
          i += 2;
          continue;
        }
        if (tc === '`') {
          const rawContent = code.slice(start + 1, i);
          i++;
          const outChunk = isGlslTemplateChunk(rawContent)
            ? minifyGlslTemplateLiteral(rawContent, { hasPrevExpr: false, hasNextExpr: false })
            : rawContent;
          emitCodeText('`' + outChunk + '`');
          canStartRegex = false;
          lastWord = '';
          break;
        }
        if (tc === '$' && code[i + 1] === '{') {
          const rawContent = code.slice(start + 1, i);
          i += 2;
          const isGlsl = isGlslTemplateChunk(rawContent);
          const outChunk = isGlsl
            ? minifyGlslTemplateLiteral(rawContent, { hasPrevExpr: false, hasNextExpr: true })
            : rawContent;
          emitCodeText('`' + outChunk + '${');
          templateBraceStack.push(braceDepth);
          templateIsGlslStack.push(isGlsl);
          braceDepth++;
          canStartRegex = true;
          lastWord = '';
          break;
        }
        i++;
      }
      continue;
    }

    // Regex literal vs division operator
    if (ch === '/' && canStartRegex) {
      let start = i;
      let inClass = false;
      i++;
      while (i < len) {
        const rc = code[i];
        if (rc === '\\') {
          i += 2;
          continue;
        }
        if (rc === '[') {
          inClass = true;
          i++;
          continue;
        }
        if (rc === ']') {
          inClass = false;
          i++;
          continue;
        }
        if (rc === '/' && !inClass) {
          i++;
          while (i < len && /[a-zA-Z]/.test(code[i])) i++;
          break;
        }
        if (rc === '\n') break;
        i++;
      }
      emitCodeText(code.slice(start, i));
      canStartRegex = false;
      lastWord = '';
      continue;
    }

    // Identifiers & keywords
    if (isIdentStart(ch)) {
      let start = i;
      i++;
      while (i < len && isIdentPart(code[i])) i++;
      const word = code.slice(start, i);
      emitCodeText(word);
      lastWord = word;
      canStartRegex = REGEX_PREV_KEYWORDS.has(word);
      continue;
    }

    // Numbers
    if (ch >= '0' && ch <= '9') {
      let start = i;
      i++;
      while (i < len && /[0-9a-fA-FxXoObBn._eE]/.test(code[i])) {
        if ((code[i] === 'e' || code[i] === 'E') && (code[i + 1] === '+' || code[i + 1] === '-')) {
          i += 2;
          continue;
        }
        i++;
      }
      emitCodeText(code.slice(start, i));
      canStartRegex = false;
      lastWord = '';
      continue;
    }

    // Closing brace: may resume an enclosing template literal
    if (ch === '}') {
      braceDepth--;
      if (templateBraceStack.length > 0 && braceDepth === templateBraceStack[templateBraceStack.length - 1]) {
        templateBraceStack.pop();
        const wasGlsl = templateIsGlslStack.pop() || false;
        const start = i;
        i++; // consume '}'
        while (i < len) {
          const tc = code[i];
          if (tc === '\\') {
            i += 2;
            continue;
          }
          if (tc === '`') {
            const rawContent = code.slice(start + 1, i);
            i++;
            const isGlsl = wasGlsl || isGlslTemplateChunk(rawContent);
            const outChunk = isGlsl
              ? minifyGlslTemplateLiteral(rawContent, { hasPrevExpr: true, hasNextExpr: false })
              : rawContent;
            emitCodeText('}' + outChunk + '`');
            canStartRegex = false;
            lastWord = '';
            break;
          }
          if (tc === '$' && code[i + 1] === '{') {
            const rawContent = code.slice(start + 1, i);
            i += 2;
            const isGlsl = wasGlsl || isGlslTemplateChunk(rawContent);
            const outChunk = isGlsl
              ? minifyGlslTemplateLiteral(rawContent, { hasPrevExpr: true, hasNextExpr: true })
              : rawContent;
            emitCodeText('}' + outChunk + '${');
            templateBraceStack.push(braceDepth);
            templateIsGlslStack.push(isGlsl);
            braceDepth++;
            canStartRegex = true;
            lastWord = '';
            break;
          }
          i++;
        }
        continue;
      }
      emitCodeText('}');
      canStartRegex = true;
      lastWord = '';
      i++;
      continue;
    }

    if (ch === '{') {
      braceDepth++;
      emitCodeText('{');
      canStartRegex = true;
      lastWord = '';
      i++;
      continue;
    }

    if (ch === '(') {
      parenCondStack.push(COND_PAREN_KEYWORDS.has(lastWord));
      emitCodeText('(');
      canStartRegex = true;
      lastWord = '';
      i++;
      continue;
    }

    if (ch === ')') {
      const wasCond = parenCondStack.pop() || false;
      emitCodeText(')');
      canStartRegex = wasCond;
      lastWord = '';
      i++;
      continue;
    }

    // Punctuation & operators
    if (ch === '+' && next === '+') {
      emitCodeText('++');
      i += 2;
      continue;
    }
    if (ch === '-' && next === '-') {
      emitCodeText('--');
      i += 2;
      continue;
    }

    emitCodeText(ch);
    canStartRegex = !/[)\]]/.test(ch);
    lastWord = '';
    i++;
  }

  return out.join('');
}

function compactCssSafe(css) {
  let out = css.replace(/\/\*[\s\S]*?\*\//g, '');
  out = out.replace(/^[ \t]+|[ \t]+$/gm, '');
  out = out.replace(/\n{2,}/g, '\n');
  out = out.replace(/[ \t]{2,}/g, ' ');
  return out.trim();
}

function resolveImport(fromFile, spec) {
  if (spec === 'three') {
    return threeModulePath;
  }
  if (spec.startsWith('three/addons/')) {
    return path.resolve(projectRoot, 'node_modules/three/examples/jsm/', spec.slice('three/addons/'.length));
  }
  if (spec === './three.core.js' || spec === './three.core.min.js') {
    return threeCorePath;
  }
  const direct = path.resolve(path.dirname(fromFile), spec);
  if (fs.existsSync(direct)) return direct;
  if (spec.includes('node_modules/')) {
    const idx = spec.indexOf('node_modules/');
    const rootFallback = path.resolve(projectRoot, spec.slice(idx));
    if (fs.existsSync(rootFallback)) return rootFallback;
  }
  return direct;
}

const ARCHIVE_LOADER_HTTP_CHUNK = `const _loading = { webgl: false, cinema: false, canvas: false };
const _promises = { webgl: null, cinema: null, canvas: null };
const _unavailable = { webgl: false, cinema: false, canvas: false };

export function resolveArchiveEngineKind(presetOrEngine) {
  const raw = typeof presetOrEngine === 'string'
    ? presetOrEngine
    : (presetOrEngine && typeof presetOrEngine === 'object' ? presetOrEngine.engine : '');
  const eng = String(raw || '').trim().toLowerCase();
  if (eng === 'webgl' || eng === 'webgl2') return 'webgl';
  if (eng === 'cinema3d' || eng === 'cinema') return 'cinema';
  return 'canvas';
}

function normalizeKind(kind) {
  return resolveArchiveEngineKind(kind);
}

function markArchiveUnavailable(kind) {
  if (typeof window === 'undefined') return;
  if (kind) {
    _unavailable[kind] = true;
    window.__SONORA_ARCHIVE_UNAVAILABLE_ENGINES__ = window.__SONORA_ARCHIVE_UNAVAILABLE_ENGINES__ || {};
    window.__SONORA_ARCHIVE_UNAVAILABLE_ENGINES__[kind] = true;
    if (_unavailable.webgl && _unavailable.cinema && _unavailable.canvas) {
      window.__SONORA_ARCHIVE_CHUNK_UNAVAILABLE__ = true;
    }
  } else {
    window.__SONORA_ARCHIVE_CHUNK_UNAVAILABLE__ = true;
  }
  try {
    if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('sonora:archive-unavailable', { detail: { engine: kind || null } }));
    }
  } catch {}
}

export function isArchiveAvailable(kind) {
  if (typeof window === 'undefined') return true;
  if (window.__SONORA_ARCHIVE_CHUNK_UNAVAILABLE__ === true) return false;
  if (kind !== undefined) {
    const k = normalizeKind(kind);
    if (_unavailable[k] || (window.__SONORA_ARCHIVE_UNAVAILABLE_ENGINES__ && window.__SONORA_ARCHIVE_UNAVAILABLE_ENGINES__[k] === true)) {
      return false;
    }
  }
  const proto = window.location && window.location.protocol;
  return proto === 'http:' || proto === 'https:';
}

export function isArchiveEngineLoaded(kind) {
  const k = normalizeKind(kind);
  return Boolean(
    typeof window !== 'undefined'
    && window.__SONORA_ARCHIVE_LOADED_ENGINES__
    && window.__SONORA_ARCHIVE_LOADED_ENGINES__[k] === true
  );
}

export function isArchiveLoadedForPreset(presetOrEngine) {
  return isArchiveEngineLoaded(resolveArchiveEngineKind(presetOrEngine));
}

export function isArchiveEngineLoading(kind) {
  return Boolean(_loading[normalizeKind(kind)]);
}

export function loadArchiveEngine(kind) {
  const k = normalizeKind(kind);
  if (isArchiveEngineLoaded(k)) return Promise.resolve(true);
  if (!isArchiveAvailable(k)) return Promise.resolve(false);
  if (_promises[k]) return _promises[k];
  if (typeof document === 'undefined' || !document.head) return Promise.resolve(false);

  _loading[k] = true;
  _promises[k] = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = './sonora-archive-' + k + '.js';
    script.async = true;

    const finalize = () => {
      const ok = isArchiveEngineLoaded(k);
      _loading[k] = false;
      if (!ok) _promises[k] = null;
      resolve(ok);
    };

    script.onload = () => {
      const ready = window.__SONORA_ARCHIVE_READY_BY_ENGINE__
        && window.__SONORA_ARCHIVE_READY_BY_ENGINE__[k];
      if (ready && typeof ready.then === 'function') {
        ready.then(finalize, () => {
          _loading[k] = false;
          _promises[k] = null;
          resolve(false);
        });
      } else {
        finalize();
      }
    };

    script.onerror = () => {
      _loading[k] = false;
      _promises[k] = null;
      try { script.remove(); } catch {}
      markArchiveUnavailable(k);
      resolve(false);
    };

    try {
      document.head.appendChild(script);
    } catch {
      _loading[k] = false;
      _promises[k] = null;
      try { script.remove(); } catch {}
      markArchiveUnavailable(k);
      resolve(false);
    }
  });

  return _promises[k];
}

export function ensureArchiveForPreset(presetOrEngine) {
  return loadArchiveEngine(resolveArchiveEngineKind(presetOrEngine));
}

export function isArchiveLoaded() {
  return isArchiveEngineLoaded('webgl') && isArchiveEngineLoaded('cinema') && isArchiveEngineLoaded('canvas');
}

export function isArchiveLoading() {
  return _loading.webgl || _loading.cinema || _loading.canvas;
}

export function ensureArchiveLoaded() {
  if (isArchiveLoaded()) return Promise.resolve(true);
  if (!isArchiveAvailable()) return Promise.resolve(false);
  return Promise.all([
    loadArchiveEngine('webgl'),
    loadArchiveEngine('cinema'),
    loadArchiveEngine('canvas'),
  ]).then((results) => results.every(Boolean));
}
`;

function parseModuleDeps(code, absPath, { includeDynamic = false } = {}) {
  const imports = [];
  const reexports = [];
  const dynamicImports = [];

  // Match standard line-anchored imports + minified Three.js imports (after */ or ;)
  const importRe = /(?:^|(?<=\*\/)|(?<=;))\s*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]\s*;?/gm;
  let m;
  while ((m = importRe.exec(code)) !== null) {
    imports.push({ full: m[0], clause: m[1].trim(), spec: m[2].trim() });
  }

  // Match re-exports: export { a, b as c } from './three.core.js';
  const reexportRe = /(?:^|(?<=\*\/)|(?<=;))\s*export\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]\s*;?/gm;
  while ((m = reexportRe.exec(code)) !== null) {
    reexports.push({ full: m[0], list: m[1].trim(), spec: m[2].trim() });
  }

  if (includeDynamic && absPath === archiveLoaderAbs) {
    const dynRe = /import\(\s*['"](\.\/[^'"]+\.js)['"]\s*\)/g;
    while ((m = dynRe.exec(code)) !== null) {
      dynamicImports.push({ full: m[0], spec: m[1].trim() });
    }
  }

  return { imports, reexports, dynamicImports };
}

function readSourceForBundling(absPath) {
  if (absPath === archiveLoaderAbs) {
    if (!fullArchive) {
      return ARCHIVE_LOADER_HTTP_CHUNK;
    }
    const raw = fs.readFileSync(absPath, 'utf8');
    return `if (typeof window !== 'undefined') window.__SONORA_ARCHIVE_BUNDLED__ = true;\n${raw}`;
  }
  return fs.readFileSync(absPath, 'utf8');
}

function visit(absPath) {
  if (visited.has(absPath)) return;
  visited.add(absPath);
  const code = readSourceForBundling(absPath);
  const { imports, reexports, dynamicImports } = parseModuleDeps(code, absPath, {
    includeDynamic: fullArchive && absPath === archiveLoaderAbs,
  });
  for (const imp of imports) {
    visit(resolveImport(absPath, imp.spec));
  }
  for (const re of reexports) {
    visit(resolveImport(absPath, re.spec));
  }
  for (const dyn of dynamicImports) {
    visit(resolveImport(absPath, dyn.spec));
  }
  orderedFiles.push({ absPath, code, imports, reexports, dynamicImports });
}

function parseExportList(listStr) {
  const entries = [];
  for (const raw of listStr.split(',')) {
    const item = raw.trim();
    if (!item) continue;
    const asMatch = item.match(/^([A-Za-z0-9_$]+)\s+as\s+([A-Za-z0-9_$]+)$/);
    if (asMatch) {
      entries.push(`${asMatch[2]}: ${asMatch[1]}`);
    } else {
      entries.push(item);
    }
  }
  return entries;
}

function compileBundledModule({
  absPath,
  code,
  imports,
  reexports,
  dynamicImports,
  isEntry = false,
  assignPrefix = null,
}) {
  const relId = path.relative(rendererDir, absPath).replace(/\\/g, '/');
  let body = code;

  // Rewrite static imports into __mods destructuring / namespace assignment
  for (const imp of imports) {
    const targetRel = path.relative(rendererDir, resolveImport(absPath, imp.spec)).replace(/\\/g, '/');
    let replacement = '';
    if (imp.clause.startsWith('*')) {
      const nsMatch = imp.clause.match(/^\*\s+as\s+([A-Za-z0-9_$]+)$/);
      replacement = `const ${nsMatch ? nsMatch[1] : '__ns'} = __mods[${JSON.stringify(targetRel)}];`;
    } else if (imp.clause.startsWith('{')) {
      const inner = imp.clause.slice(1, -1).replace(/\s+as\s+/g, ': ');
      replacement = `const { ${inner} } = __mods[${JSON.stringify(targetRel)}];`;
    } else if (imp.clause.includes('{')) {
      const commaIdx = imp.clause.indexOf(',');
      const defName = imp.clause.slice(0, commaIdx).trim();
      const rest = imp.clause.slice(commaIdx + 1).trim();
      const inner = rest.slice(1, -1).replace(/\s+as\s+/g, ': ');
      replacement = `const ${defName} = __mods[${JSON.stringify(targetRel)}].default;\nconst { ${inner} } = __mods[${JSON.stringify(targetRel)}];`;
    } else {
      replacement = `const ${imp.clause} = __mods[${JSON.stringify(targetRel)}].default;`;
    }
    body = body.replace(imp.full, () => `\n${replacement}\n`);
  }

  // Rewrite dynamic imports to Promise.resolve(__mods[target])
  for (const dyn of dynamicImports) {
    const targetRel = path.relative(rendererDir, resolveImport(absPath, dyn.spec)).replace(/\\/g, '/');
    body = body.replace(dyn.full, () => `Promise.resolve(__mods[${JSON.stringify(targetRel)}])`);
  }

  // Rewrite re-exports: export { a, b as c } from '...'
  const reexportMergeExprs = [];
  for (let i = 0; i < reexports.length; i++) {
    const re = reexports[i];
    const targetRel = path.relative(rendererDir, resolveImport(absPath, re.spec)).replace(/\\/g, '/');
    const props = [];
    for (const raw of re.list.split(',')) {
      const item = raw.trim();
      if (!item) continue;
      const asMatch = item.match(/^([A-Za-z0-9_$]+)\s+as\s+([A-Za-z0-9_$]+)$/);
      if (asMatch) {
        props.push(`${asMatch[2]}: __re${i}.${asMatch[1]}`);
      } else {
        props.push(`${item}: __re${i}.${item}`);
      }
    }
    body = body.replace(re.full, () => `\nconst __re${i} = __mods[${JSON.stringify(targetRel)}];\n`);
    reexportMergeExprs.push(`{ ${props.join(', ')} }`);
  }

  // Handle audiomotion-analyzer special tail exports
  const exportNames = [];
  if (relId.includes('audioMotion-analyzer')) {
    body = body.replace(/export\s*\{\s*AudioMotionAnalyzer\s*\};?/g, '');
    body = body.replace(/export\s+default\s+AudioMotionAnalyzer;?/g, '');
    exportNames.push('default: AudioMotionAnalyzer', 'AudioMotionAnalyzer');
  } else {
    body = body.replace(/^export\s+(const|let|var)\s+([A-Za-z0-9_$]+)\s*=/gm, (_, kw, name) => {
      exportNames.push(name);
      return `${kw} ${name} =`;
    });
    body = body.replace(/^export\s+class\s+([A-Za-z0-9_$]+)/gm, (_, name) => {
      exportNames.push(name);
      return `class ${name}`;
    });
    body = body.replace(/^export\s+(async\s+)?function\s+([A-Za-z0-9_$]+)/gm, (_, asyncKw = '', name) => {
      exportNames.push(name);
      return `${asyncKw}function ${name}`;
    });
    body = body.replace(/(?:^|(?<=;)|(?<=\}))\s*export\s*\{([^}]+)\}\s*;?/gm, (_, list) => {
      exportNames.push(...parseExportList(list));
      return '';
    });
  }

  const rawBytes = Buffer.byteLength(body);
  body = compactJsLexerSafe(body);
  body = body.replace(/<\/script>/gi, '<\\/script>');
  const compactedBytes = Buffer.byteLength(body);

  let exportBlock = '';
  if (reexportMergeExprs.length > 0) {
    const localObj = exportNames.length ? `{ ${exportNames.join(', ')} }` : '{}';
    exportBlock = `\nreturn Object.assign({}, ${reexportMergeExprs.join(', ')}, ${localObj});`;
  } else if (exportNames.length > 0) {
    exportBlock = `\nreturn { ${exportNames.join(', ')} };`;
  }

  const compiledCode = isEntry
    ? `(function(){\n${body}\n})();\n`
    : `${assignPrefix ?? `__mods[${JSON.stringify(relId)}]=`}(function(){\n${body}${exportBlock}\n})();\n`;

  return { relId, rawBytes, compactedBytes, compiledCode };
}

function minifyWithBun(sourceJs, filenameLabel) {
  const bunCandidates = [
    process.env.BUN_BIN,
    '/usr/local/bun/bin/bun',
    'bun',
  ].filter(Boolean);
  if (process.argv.includes('--no-minify')) {
    return { code: sourceJs, bunUsed: false };
  }
  for (const bunBin of bunCandidates) {
    if (bunBin.includes('/') && !fs.existsSync(bunBin)) continue;
    const tmpIn = path.join(os.tmpdir(), `sonora-bundle-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.js`);
    try {
      fs.writeFileSync(tmpIn, sourceJs);
      const minOut = execFileSync(bunBin, ['build', tmpIn, '--minify', '--target=browser'], {
        encoding: 'utf8',
        maxBuffer: 48 * 1024 * 1024,
      });
      if (minOut && minOut.length > 1000 && minOut.length < sourceJs.length) {
        const safeMin = minOut.replace(/<\/script>/gi, '<\\/script>');
        new vm.Script(safeMin, { filename: filenameLabel });
        return { code: safeMin, bunUsed: true };
      }
    } catch {
      // Fall back cleanly to lexer-safe compacted JS
    } finally {
      try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch {}
    }
  }
  return { code: sourceJs, bunUsed: false };
}

const entryPath = path.join(rendererDir, 'app.js');
visit(entryPath);

const chunks = [];
chunks.push('(function(){\n"use strict";\nconst __mods=Object.create(null);\nif(typeof window!=="undefined")window.__SONORA_MODS__=__mods;\n');

const stats = [];
for (const mod of orderedFiles) {
  const compiled = compileBundledModule({
    ...mod,
    isEntry: mod.absPath === entryPath,
  });
  stats.push({ relId: compiled.relId, rawBytes: compiled.rawBytes, compactedBytes: compiled.compactedBytes });
  chunks.push(compiled.compiledCode);
}
chunks.push('})();\n');

const preMinMainJs = chunks.join('');
new vm.Script(preMinMainJs, { filename: path.basename(outHtmlPath) });

const mainMinResult = minifyWithBun(preMinMainJs, path.basename(outHtmlPath));
const bundledJs = mainMinResult.code;
const bunUsed = mainMinResult.bunUsed;

const compactedCss = compactCssSafe(stylesCss);

let finalHtml;
let gzStats = null;
if (!fullArchive) {
  finalHtml = indexHtml.replace(
    '<link rel="stylesheet" href="./styles.css">',
    () => `<style>\n${compactedCss}\n</style>`
  );
  finalHtml = finalHtml.replace(
    /<script\s+type="importmap">[\s\S]*?<\/script>\s*/i,
    ''
  );

  const rawBundledJsBytes = Buffer.byteLength(bundledJs, 'utf8');
  const gzBuffer = zlib.gzipSync(Buffer.from(bundledJs, 'utf8'), { level: 9 });
  const gzBytes = gzBuffer.length;
  const gzBase64 = gzBuffer.toString('base64');
  const gzBase64Bytes = Buffer.byteLength(gzBase64, 'utf8');

  const inlineBootstrapJs =
    '(function(){"use strict";' +
    'var t0=typeof performance!=="undefined"?performance.now():Date.now();' +
    'window.__SONORA_BOOT_READY__=new Promise(function(resolve,reject){' +
    'try{' +
    'var el=document.getElementById("sonora-gz-payload");' +
    'if(!el)throw new Error("Missing sonora-gz-payload");' +
    'var bin=atob(el.textContent.trim());' +
    'var len=bin.length,bytes=new Uint8Array(len);' +
    'for(var i=0;i<len;i++)bytes[i]=bin.charCodeAt(i);' +
    'var stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));' +
    'new Response(stream).text().then(function(jsCode){' +
    'var t1=typeof performance!=="undefined"?performance.now():Date.now();' +
    'window.__SONORA_GZIP_DECODE_MS__=+(t1-t0).toFixed(2);' +
    'try{el.remove();}catch(_){}' +
    'var s=document.createElement("script");' +
    's.text=jsCode;' +
    '(document.head||document.documentElement).appendChild(s);' +
    'if(window.sonora&&window.__SONORA_MODS__){resolve(window.sonora);}' +
    'else{var e=new Error("Sonora boot incomplete: missing window.sonora or window.__SONORA_MODS__");console.error("[Sonora Boot]",e);reject(e);}' +
    '},function(err){console.error("[Sonora Boot] Decompression failed:",err);reject(err);});' +
    '}catch(err){console.error("[Sonora Boot] Bootstrap failed:",err);reject(err);}' +
    '});' +
    '})();';
  new vm.Script(inlineBootstrapJs, { filename: 'sonora-gz-bootstrap.js' });

  finalHtml = finalHtml.replace(
    '<script type="module" src="./app.js"></script>',
    () => `<script id="sonora-gz-payload" type="text/plain">${gzBase64}</script>\n<script>${inlineBootstrapJs}</script>`
  );
  gzStats = { rawBundledJsBytes, gzBytes, gzBase64Bytes };
} else {
  finalHtml = indexHtml.replace(
    '<link rel="stylesheet" href="./styles.css">',
    () => `<style>\n${compactedCss}\n</style>`
  );
  finalHtml = finalHtml.replace(
    /<script\s+type="importmap">[\s\S]*?<\/script>\s*/i,
    ''
  );
  finalHtml = finalHtml.replace(
    '<script type="module" src="./app.js"></script>',
    () => `<script>\n${bundledJs}\n</script>`
  );
}

const totalBytes = Buffer.byteLength(finalHtml);

const WEBGL_ARCHIVE_SPECS = new Set(['./webgl-shaders-archive.js']);
const CINEMA_ARCHIVE_SPECS = new Set([
  './cinema-scenes-archive-core.js',
  './cinema-scenes-batch1.js',
  './cinema-scenes-fluid.js',
  './cinema-scenes-rebuilds.js',
  './cinema-scenes-batch3.js',
  './cinema-scenes-batch4.js',
  './cinema-scenes-batch5.js',
  './cinema-scenes-batch6.js',
]);

function buildEngineRegistrationJs(kind) {
  if (kind === 'webgl') {
    return `
const { SonoraWebGLEngine } = __mods['webgl-engine.js'];
const { COMMON_HEADER, VOXEL_STRAND_GLSL } = SonoraWebGLEngine.getCommonShaderDeps();
SonoraWebGLEngine.registerArchivedShaders(
  __mods['webgl-shaders-archive.js'].buildArchivedWebGLShaders(COMMON_HEADER, VOXEL_STRAND_GLSL)
);
`;
  }
  if (kind === 'cinema') {
    return `
const { registerArchivedCinemaBuilders } = __mods['cinema-scenes.js'];
const cinCore = __mods['cinema-scenes-archive-core.js'];
const cinBatch1 = __mods['cinema-scenes-batch1.js'];
const cinFluid = __mods['cinema-scenes-fluid.js'];
const cinRebuilds = __mods['cinema-scenes-rebuilds.js'];
const cinBatch3 = __mods['cinema-scenes-batch3.js'];
const cinBatch4 = __mods['cinema-scenes-batch4.js'];
const cinBatch5 = __mods['cinema-scenes-batch5.js'];
const cinBatch6 = __mods['cinema-scenes-batch6.js'];
registerArchivedCinemaBuilders({
  'caldera-infrasound': cinCore.buildCalderaInfrasoundScene,
  'theia-impact': cinCore.buildTheiaImpactScene,
  'neon-rain': cinBatch1.buildNeonRainScene,
  'iceland-aurora': cinBatch1.buildIcelandAuroraScene,
  'solar-eclipse': cinBatch1.buildSolarEclipseScene,
  'dolomites-alpenglow': cinBatch1.buildDolomitesAlpenglowScene,
  'sahara-dunes': cinBatch1.buildSaharaDunesScene,
  'abyssal-ink-gold': cinFluid.buildAbyssalInkGoldScene,
  'pelagic-swell': cinFluid.buildPelagicSwellScene,
  'supercell-mesocyclone': cinFluid.buildSupercellMesocycloneScene,
  'metro-monorail': cinRebuilds.buildMetroMonorailScene,
  'orbital-observatory': cinRebuilds.buildOrbitalObservatoryScene,
  'subglacial-cavern': cinRebuilds.buildSubglacialCavernScene,
  'hydrothermal-vents': cinRebuilds.buildHydrothermalVentsScene,
  'kyoto-bamboo-rain': cinBatch3.buildKyotoBambooRainScene,
  'venice-canal': cinBatch3.buildVeniceCanalScene,
  'cosmic-web': cinBatch3.buildCosmicWebScene,
  'ligo-chirp': cinBatch3.buildLigoChirpScene,
  'gargantua-accretion': cinBatch4.buildGargantuaAccretionScene,
  'anamorphic-rig': cinBatch4.buildAnamorphicRigScene,
  'bose-einstein': cinBatch4.buildBoseEinsteinScene,
  'cathedral-rose': cinBatch5.buildCathedralRoseScene,
  'holographic-stage': cinBatch5.buildHolographicStageScene,
  'neon-gallery': cinBatch5.buildNeonGalleryScene,
  'fog-matrix': cinBatch6.buildFogMatrixScene,
  'schlieren-mach': cinBatch6.buildSchlierenMachScene,
  'starling-murmuration': cinBatch6.buildStarlingMurmurationScene,
  'brutalist-sanctuary': cinBatch6.buildBrutalistSanctuaryScene,
});
`;
  }
  return `
const { SonoraCanvasEngine } = __mods['canvas-engine.js'];
const { CarAudioDeckRenderer } = __mods['car-audio-decks.js'];
CarAudioDeckRenderer.registerArchivedCarModules({
  video: __mods['car-video-decks.js'],
  legends: __mods['car-legends-decks.js'],
  icons: __mods['car-icons-decks.js'],
});
__mods['canvas-classic-archive.js'].installClassicCanvasArchive(SonoraCanvasEngine);
SonoraCanvasEngine.registerArchivedSuites({
  aero: __mods['aero-suite.js'].AeroSuiteEngine,
  win: __mods['windows-suites.js'].WindowsSuitesEngine,
  cls: __mods['classic-abstract-viz.js'].ClassicAbstractVizEngine,
  alien: __mods['alien-decks.js'].AlienDeckRenderer,
  fallout: __mods['fallout-decks.js'].FalloutDeckRenderer,
  art: __mods['creative-viz.js'].CreativeVizEngine,
  hokusai: __mods['hokusai-suite.js'].HokusaiSuiteEngine,
  wyland: __mods['wyland-suite.js'].WylandSuiteEngine,
  phenomena: __mods['phenomena-suite.js'].PhenomenaSuiteEngine,
  skunk: __mods['skunkworks-suite.js'].SkunkWorksSuiteEngine,
  arch: __mods['sonic-architect-suite.js'].SonicArchitectSuiteEngine,
  retro: __mods['retro-computing-suite.js'].RetroComputingSuiteEngine,
  tele: __mods['broadcast-telemetry-suite.js'].BroadcastTelemetrySuite,
  bio: __mods['biomedical-lab-suite.js'].BiomedicalLabSuite,
  astro: __mods['astrophysics-space-suite.js'].AstrophysicsSpaceSuite,
  net: __mods['cyber-netops-suite.js'].CyberNetopsSuite,
  geo: __mods['geophysics-weather-suite.js'].GeophysicsWeatherSuite,
  horo: __mods['horology-automata-suite.js'].HorologyAutomataSuite,
  mod: __mods['modular-eurorack-suite.js'].ModularEurorackSuite,
  phys: __mods['psychoacoustic-suite.js'].PsychoacousticSuite,
  cine: __mods['cinematic-worlds-suite.js'].CinematicWorldsSuite,
  qcos: __mods['quantum-cosmos-suite.js'].QuantumCosmosSuite,
  bio8: __mods['organic-bio-suite.js'].OrganicBioSuite,
  arc8: __mods['cyber-arcade-suite.js'].CyberArcadeSuite,
  kin8: __mods['kinetic-sculpture-suite.js'].KineticSculptureSuite,
  auto8: __mods['luxury-automotive-suite.js'].LuxuryAutomotiveSuite,
  lit8: __mods['architectural-light-suite.js'].ArchitecturalLightSuite,
  ndsp: __mods['nextgen-dsp-suite.js'].NextGenDspSuite,
  pcb: __mods['circuit-pcb-suite.js'].CircuitPcbSuite,
});
`;
}

const archiveChunkInfos = [];
if (!fullArchive) {
  const archiveLoaderRaw = fs.readFileSync(archiveLoaderAbs, 'utf8');
  const archDeps = parseModuleDeps(archiveLoaderRaw, archiveLoaderAbs, { includeDynamic: true });
  const engineSpecs = { webgl: [], cinema: [], canvas: [] };
  for (const dyn of archDeps.dynamicImports) {
    if (WEBGL_ARCHIVE_SPECS.has(dyn.spec)) {
      engineSpecs.webgl.push(dyn.spec);
    } else if (CINEMA_ARCHIVE_SPECS.has(dyn.spec)) {
      engineSpecs.cinema.push(dyn.spec);
    } else {
      engineSpecs.canvas.push(dyn.spec);
    }
  }

  const leaked = new Set();
  for (const kind of ['webgl', 'cinema', 'canvas']) {
    const engineVisited = new Set();
    const engineOrderedFiles = [];
    let sharedExcludedCount = 0;

    const visitEngine = (absPath) => {
      if (visited.has(absPath)) {
        sharedExcludedCount++;
        return;
      }
      if (engineVisited.has(absPath)) return;
      engineVisited.add(absPath);
      const code = fs.readFileSync(absPath, 'utf8');
      const deps = parseModuleDeps(code, absPath, { includeDynamic: false });
      for (const imp of deps.imports) {
        visitEngine(resolveImport(absPath, imp.spec));
      }
      for (const re of deps.reexports) {
        visitEngine(resolveImport(absPath, re.spec));
      }
      engineOrderedFiles.push({ absPath, code, ...deps });
    };

    for (const spec of engineSpecs[kind]) {
      visitEngine(resolveImport(archiveLoaderAbs, spec));
    }

    for (const mod of engineOrderedFiles) {
      const relId = path.relative(rendererDir, mod.absPath).replace(/\\/g, '/');
      if (preMinMainJs.includes(`__mods[${JSON.stringify(relId)}]=`)) {
        leaked.add(relId);
      }
    }

    const chunkName = `sonora-archive-${kind}.js`;
    const outChunkPath = path.resolve(projectRoot, chunkName);
    const kindLit = JSON.stringify(kind);
    const archChunks = [];
    archChunks.push('(function(){\n"use strict";\n');
    archChunks.push(`function __install(){\nconst __mods=window.__SONORA_MODS__;\nif(!__mods)return false;\n`);
    archChunks.push(`if(window.__SONORA_ARCHIVE_LOADED_ENGINES__&&window.__SONORA_ARCHIVE_LOADED_ENGINES__[${kindLit}])return true;\n`);
    for (const mod of engineOrderedFiles) {
      const relId = path.relative(rendererDir, mod.absPath).replace(/\\/g, '/');
      const idKey = JSON.stringify(relId);
      const compiled = compileBundledModule({
        ...mod,
        isEntry: false,
        assignPrefix: `if(!__mods[${idKey}])__mods[${idKey}]=`,
      });
      archChunks.push(compiled.compiledCode);
    }
    archChunks.push(buildEngineRegistrationJs(kind));
    archChunks.push(`window.__SONORA_ARCHIVE_LOADED_ENGINES__=window.__SONORA_ARCHIVE_LOADED_ENGINES__||{};\n`);
    archChunks.push(`window.__SONORA_ARCHIVE_LOADED_ENGINES__[${kindLit}]=true;\n`);
    archChunks.push(
      'if(window.__SONORA_ARCHIVE_LOADED_ENGINES__.webgl&&window.__SONORA_ARCHIVE_LOADED_ENGINES__.cinema&&window.__SONORA_ARCHIVE_LOADED_ENGINES__.canvas){window.__SONORA_ARCHIVE_CHUNK_LOADED__=true;}\n'
    );
    archChunks.push('return true;\n}\n');
    archChunks.push('window.__SONORA_ARCHIVE_READY_BY_ENGINE__=window.__SONORA_ARCHIVE_READY_BY_ENGINE__||{};\n');
    archChunks.push(
      `if(window.__SONORA_MODS__){window.__SONORA_ARCHIVE_READY_BY_ENGINE__[${kindLit}]=Promise.resolve(__install());}` +
      `else if(window.__SONORA_BOOT_READY__&&typeof window.__SONORA_BOOT_READY__.then==='function'){window.__SONORA_ARCHIVE_READY_BY_ENGINE__[${kindLit}]=window.__SONORA_BOOT_READY__.then(function(){return __install();},function(){return false;});}` +
      `else{window.__SONORA_ARCHIVE_READY_BY_ENGINE__[${kindLit}]=Promise.resolve(false);}\n`
    );
    archChunks.push('})();\n');

    const preMinChunkJs = archChunks.join('');
    new vm.Script(preMinChunkJs, { filename: chunkName });
    const chunkMinResult = minifyWithBun(preMinChunkJs, chunkName);
    new vm.Script(chunkMinResult.code, { filename: chunkName });
    fs.writeFileSync(outChunkPath, chunkMinResult.code);

    archiveChunkInfos.push({
      kind,
      path: outChunkPath,
      bytes: Buffer.byteLength(chunkMinResult.code),
      moduleCount: engineOrderedFiles.length,
      sharedExcludedCount,
      bunUsed: chunkMinResult.bunUsed,
    });
  }

  // Hard check: ensure zero archive-only modules from any of the 3 chunks leaked into sonora-standalone.html
  if (leaked.size > 0) {
    throw new Error(`Archive modules leaked into ${path.basename(outHtmlPath)}: ${Array.from(leaked).join(', ')}`);
  }
}

fs.writeFileSync(outHtmlPath, finalHtml);

const modeLabel = fullArchive ? 'FULL ARCHIVE' : 'STUDIO STANDALONE';
console.log(
  `Built ${path.basename(outHtmlPath)} [${modeLabel}] — ${totalBytes} bytes (${(totalBytes / (1024 * 1024)).toFixed(2)} MB, ${orderedFiles.length} modules, three=${path.basename(threeModulePath)}, minify=${bunUsed ? 'bun' : 'lexer'})`
);
if (gzStats) {
  console.log(
    `  Gzip payload: rawJs=${gzStats.rawBundledJsBytes} bytes, gzip=${gzStats.gzBytes} bytes, base64=${gzStats.gzBase64Bytes} bytes, totalHtml=${totalBytes} bytes`
  );
}
for (const info of archiveChunkInfos) {
  console.log(
    `Built ${path.basename(info.path)} [ARCHIVE:${info.kind.toUpperCase()}] — ${info.bytes} bytes (${(info.bytes / (1024 * 1024)).toFixed(2)} MB, ${info.moduleCount} modules, sharedExcludedRefs=${info.sharedExcludedCount}, minify=${info.bunUsed ? 'bun' : 'lexer'})`
  );
}

if (process.argv.includes('--stats')) {
  stats.sort((a, b) => b.compactedBytes - a.compactedBytes);
  console.log('Top 20 modules (compacted bytes):');
  for (const s of stats.slice(0, 20)) {
    console.log(
      `  ${(s.compactedBytes / 1024).toFixed(1).padStart(7)} KB (raw ${(s.rawBytes / 1024).toFixed(1).padStart(7)} KB)  ${s.relId}`
    );
  }
  console.log(`  CSS: ${(Buffer.byteLength(compactedCss) / 1024).toFixed(1)} KB (raw ${(Buffer.byteLength(stylesCss) / 1024).toFixed(1)} KB)`);
}
