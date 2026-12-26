// Sonora — Zero-Dependency Standalone HTML Bundler
// Modes:
//   node app/build-preview.mjs                 -> Studio Standalone (sonora-standalone.html, excludes archive)
//   node app/build-preview.mjs --full-archive  -> Full Archive Standalone (sonora-standalone-full.html)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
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
  // For 'code' entries inside template `${...}`, track braceDepth.
  const templateBraceStack = [];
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
      let start = i;
      i++;
      while (i < len) {
        const tc = code[i];
        if (tc === '\\') {
          i += 2;
          continue;
        }
        if (tc === '`') {
          i++;
          emitCodeText(code.slice(start, i));
          canStartRegex = false;
          lastWord = '';
          break;
        }
        if (tc === '$' && code[i + 1] === '{') {
          i += 2;
          emitCodeText(code.slice(start, i));
          templateBraceStack.push(braceDepth);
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
        let start = i;
        i++; // consume '}'
        while (i < len) {
          const tc = code[i];
          if (tc === '\\') {
            i += 2;
            continue;
          }
          if (tc === '`') {
            i++;
            emitCodeText(code.slice(start, i));
            canStartRegex = false;
            lastWord = '';
            break;
          }
          if (tc === '$' && code[i + 1] === '{') {
            i += 2;
            emitCodeText(code.slice(start, i));
            templateBraceStack.push(braceDepth);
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

const ARCHIVE_LOADER_STUB = `if (typeof window !== 'undefined') window.__SONORA_ARCHIVE_BUNDLED__ = false;
export function isArchiveAvailable() { return false; }
export function isArchiveLoaded() { return false; }
export function ensureArchiveLoaded() { return Promise.resolve(false); }
`;

function parseModuleDeps(code, absPath) {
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

  // Only traverse dynamic import('./...') in --full-archive mode
  if (fullArchive && absPath === archiveLoaderAbs) {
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
      return ARCHIVE_LOADER_STUB;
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
  const { imports, reexports, dynamicImports } = parseModuleDeps(code, absPath);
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

const entryPath = path.join(rendererDir, 'app.js');
visit(entryPath);

const chunks = [];
chunks.push('(function(){\n"use strict";\nconst __mods=Object.create(null);\n');

const stats = [];

for (const { absPath, code, imports, reexports, dynamicImports } of orderedFiles) {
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

  // Rewrite dynamic imports in --full-archive mode to Promise.resolve(__mods[target])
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
  stats.push({ relId, rawBytes, compactedBytes });

  let exportBlock = '';
  if (reexportMergeExprs.length > 0) {
    const localObj = exportNames.length ? `{ ${exportNames.join(', ')} }` : '{}';
    exportBlock = `\nreturn Object.assign({}, ${reexportMergeExprs.join(', ')}, ${localObj});`;
  } else if (exportNames.length > 0) {
    exportBlock = `\nreturn { ${exportNames.join(', ')} };`;
  }

  if (absPath === entryPath) {
    chunks.push(`(function(){\n${body}\n})();\n`);
  } else {
    chunks.push(`__mods[${JSON.stringify(relId)}]=(function(){\n${body}${exportBlock}\n})();\n`);
  }
}

chunks.push('})();\n');
let bundledJs = chunks.join('');

// Verify pre-minification bundled JS parses cleanly via vm.Script (zero syntax errors)
new vm.Script(bundledJs, { filename: path.basename(outHtmlPath) });

// Optional AST minification pass via local bun binary (zero bun install / zero bun.lock changes)
const bunCandidates = [
  process.env.BUN_BIN,
  '/usr/local/bun/bin/bun',
  'bun',
].filter(Boolean);
let bunUsed = false;
if (!process.argv.includes('--no-minify')) {
  for (const bunBin of bunCandidates) {
    if (bunBin.includes('/') && !fs.existsSync(bunBin)) continue;
    const tmpIn = path.join(os.tmpdir(), `sonora-bundle-${process.pid}-${Date.now()}.js`);
    try {
      fs.writeFileSync(tmpIn, bundledJs);
      const minOut = execFileSync(bunBin, ['build', tmpIn, '--minify', '--target=browser'], {
        encoding: 'utf8',
        maxBuffer: 48 * 1024 * 1024,
      });
      if (minOut && minOut.length > 1000 && minOut.length < bundledJs.length) {
        const safeMin = minOut.replace(/<\/script>/gi, '<\\/script>');
        new vm.Script(safeMin, { filename: path.basename(outHtmlPath) });
        bundledJs = safeMin;
        bunUsed = true;
        break;
      }
    } catch {
      // Fall back cleanly to lexer-safe compacted JS
    } finally {
      try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch {}
    }
  }
}

const compactedCss = compactCssSafe(stylesCss);

let finalHtml = indexHtml.replace(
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

fs.writeFileSync(outHtmlPath, finalHtml);

const totalBytes = Buffer.byteLength(finalHtml);
const modeLabel = fullArchive ? 'FULL ARCHIVE' : 'STUDIO STANDALONE';
console.log(
  `Built ${path.basename(outHtmlPath)} [${modeLabel}] — ${totalBytes} bytes (${(totalBytes / (1024 * 1024)).toFixed(2)} MB, ${orderedFiles.length} modules, three=${path.basename(threeModulePath)}, minify=${bunUsed ? 'bun' : 'lexer'})`
);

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
