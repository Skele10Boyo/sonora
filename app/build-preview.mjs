// Sonora — Zero-Dependency Standalone HTML Bundler
// Topologically bundles audiomotion-analyzer + all renderer ES modules into isolated
// module closures inside a single self-contained IIFE, inlines styles.css & index.html,
// and outputs ../sonora-standalone.html.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rendererDir = path.join(__dirname, 'renderer');
const outHtmlPath = path.resolve(__dirname, '..', 'sonora-standalone.html');

const indexHtml = fs.readFileSync(path.join(rendererDir, 'index.html'), 'utf8');
const stylesCss = fs.readFileSync(path.join(rendererDir, 'styles.css'), 'utf8');

const visited = new Set();
const orderedFiles = [];

function resolveImport(fromFile, spec) {
  const direct = path.resolve(path.dirname(fromFile), spec);
  if (fs.existsSync(direct)) return direct;
  if (spec.includes('node_modules/')) {
    const idx = spec.indexOf('node_modules/');
    const rootFallback = path.resolve(__dirname, '..', spec.slice(idx));
    if (fs.existsSync(rootFallback)) return rootFallback;
  }
  return direct;
}

function parseImports(code) {
  const imports = [];
  // Matches: import DefaultName from '...';  OR  import { a, b as c } from '...';
  const importRe = /^import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"];?\s*$/gm;
  let m;
  while ((m = importRe.exec(code)) !== null) {
    imports.push({ full: m[0], clause: m[1].trim(), spec: m[2].trim() });
  }
  return imports;
}

function visit(absPath) {
  if (visited.has(absPath)) return;
  visited.add(absPath);
  const code = fs.readFileSync(absPath, 'utf8');
  const imports = parseImports(code);
  for (const imp of imports) {
    const target = resolveImport(absPath, imp.spec);
    visit(target);
  }
  orderedFiles.push({ absPath, code, imports });
}

const entryPath = path.join(rendererDir, 'app.js');
visit(entryPath);

const chunks = [];
chunks.push('(function() {\n"use strict";\nconst __mods = Object.create(null);\n');

for (const { absPath, code, imports } of orderedFiles) {
  const relId = path.relative(rendererDir, absPath).replace(/\\/g, '/');
  let body = code;

  // Rewrite imports into __mods destructuring
  for (const imp of imports) {
    const targetRel = path.relative(rendererDir, resolveImport(absPath, imp.spec)).replace(/\\/g, '/');
    let replacement = '';
    if (imp.clause.startsWith('{')) {
      const inner = imp.clause.slice(1, -1).replace(/\s+as\s+/g, ': ');
      replacement = `const { ${inner} } = __mods[${JSON.stringify(targetRel)}];`;
    } else if (imp.clause.includes('{')) {
      const [defName, rest] = imp.clause.split(',').map((s) => s.trim());
      const inner = rest.slice(1, -1).replace(/\s+as\s+/g, ': ');
      replacement = `const ${defName} = __mods[${JSON.stringify(targetRel)}].default;\nconst { ${inner} } = __mods[${JSON.stringify(targetRel)}];`;
    } else {
      replacement = `const ${imp.clause} = __mods[${JSON.stringify(targetRel)}].default;`;
    }
    body = body.replace(imp.full, replacement);
  }

  // Handle audiomotion-analyzer special tail exports
  const exportNames = [];
  if (relId.includes('audioMotion-analyzer')) {
    body = body.replace(/export\s*\{\s*AudioMotionAnalyzer\s*\};?/g, '');
    body = body.replace(/export\s+default\s+AudioMotionAnalyzer;?/g, '');
    exportNames.push('default: AudioMotionAnalyzer', 'AudioMotionAnalyzer');
  } else {
    // Collect named exports: export const NAME =, export class NAME, export function NAME
    body = body.replace(/^export\s+(const|let|var)\s+([A-Za-z0-9_$]+)\s*=/gm, (_, kw, name) => {
      exportNames.push(name);
      return `${kw} ${name} =`;
    });
    body = body.replace(/^export\s+class\s+([A-Za-z0-9_$]+)/gm, (_, name) => {
      exportNames.push(name);
      return `class ${name}`;
    });
    body = body.replace(/^export\s+function\s+([A-Za-z0-9_$]+)/gm, (_, name) => {
      exportNames.push(name);
      return `function ${name}`;
    });
    body = body.replace(/^export\s*\{([^}]+)\};?\s*$/gm, (_, list) => {
      for (const item of list.split(',').map((s) => s.trim()).filter(Boolean)) {
        exportNames.push(item);
      }
      return '';
    });
  }

  // Escape literal closing script tags if any appear in comments/strings
  body = body.replace(/<\/script>/gi, '<\\/script>');

  const exportBlock = exportNames.length ? `\nreturn { ${exportNames.join(', ')} };` : '';
  if (absPath === entryPath) {
    chunks.push(`\n/* === Entry: ${relId} === */\n(function() {\n${body}\n})();\n`);
  } else {
    chunks.push(`\n/* === Module: ${relId} === */\n__mods[${JSON.stringify(relId)}] = (function() {\n${body}${exportBlock}\n})();\n`);
  }
}

chunks.push('\n})();\n');
const bundledJs = chunks.join('');

// Embed high-resolution scene plates as base64 data URIs for zero-dependency offline standalone playback
const platesDir = path.join(rendererDir, 'plates');
const embeddedPlates = {};
if (fs.existsSync(platesDir)) {
  const plateMime = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
  for (const fname of fs.readdirSync(platesDir).sort()) {
    const ext = path.extname(fname).toLowerCase();
    if (!plateMime[ext]) continue;
    const raw = fs.readFileSync(path.join(platesDir, fname));
    embeddedPlates[fname] = `data:${plateMime[ext]};base64,${raw.toString('base64')}`;
  }
}
const platesScript = Object.keys(embeddedPlates).length
  ? `window.__SONORA_PLATES__=${JSON.stringify(embeddedPlates)};\n`
  : '';

let finalHtml = indexHtml.replace(
  '<link rel="stylesheet" href="./styles.css">',
  () => `<style>\n${stylesCss}\n</style>`
);
finalHtml = finalHtml.replace(
  '<script type="module" src="./app.js"></script>',
  () => `<script>\n${platesScript}${bundledJs}\n</script>`
);

fs.writeFileSync(outHtmlPath, finalHtml);
console.log(`Built ${outHtmlPath} (${(Buffer.byteLength(finalHtml) / 1024).toFixed(1)} KB, ${orderedFiles.length} modules, ${Object.keys(embeddedPlates).length} plates bundled)`);
