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

const projectRoot = path.resolve(__dirname, '..');

function resolveImport(fromFile, spec) {
  if (spec === 'three') {
    return path.resolve(projectRoot, 'node_modules/three/build/three.module.js');
  }
  if (spec.startsWith('three/addons/')) {
    return path.resolve(projectRoot, 'node_modules/three/examples/jsm/', spec.slice('three/addons/'.length));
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

function parseModuleDeps(code) {
  const imports = [];
  const reexports = [];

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

  return { imports, reexports };
}

function visit(absPath) {
  if (visited.has(absPath)) return;
  visited.add(absPath);
  const code = fs.readFileSync(absPath, 'utf8');
  const { imports, reexports } = parseModuleDeps(code);
  for (const imp of imports) {
    visit(resolveImport(absPath, imp.spec));
  }
  for (const re of reexports) {
    visit(resolveImport(absPath, re.spec));
  }
  orderedFiles.push({ absPath, code, imports, reexports });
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
chunks.push('(function() {\n"use strict";\nconst __mods = Object.create(null);\n');

for (const { absPath, code, imports, reexports } of orderedFiles) {
  const relId = path.relative(rendererDir, absPath).replace(/\\/g, '/');
  let body = code;

  // Rewrite imports into __mods destructuring / namespace assignment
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
    // Match both standard line-anchored and minified tail `export { ... };`
    body = body.replace(/(?:^|(?<=;)|(?<=\}))\s*export\s*\{([^}]+)\}\s*;?/gm, (_, list) => {
      exportNames.push(...parseExportList(list));
      return '';
    });
  }

  // Escape literal closing script tags if any appear in comments/strings
  body = body.replace(/<\/script>/gi, '<\\/script>');

  let exportBlock = '';
  if (reexportMergeExprs.length > 0) {
    const localObj = exportNames.length ? `{ ${exportNames.join(', ')} }` : '{}';
    exportBlock = `\nreturn Object.assign({}, ${reexportMergeExprs.join(', ')}, ${localObj});`;
  } else if (exportNames.length > 0) {
    exportBlock = `\nreturn { ${exportNames.join(', ')} };`;
  }

  if (absPath === entryPath) {
    chunks.push(`\n/* === Entry: ${relId} === */\n(function() {\n${body}\n})();\n`);
  } else {
    chunks.push(`\n/* === Module: ${relId} === */\n__mods[${JSON.stringify(relId)}] = (function() {\n${body}${exportBlock}\n})();\n`);
  }
}

chunks.push('\n})();\n');
const bundledJs = chunks.join('');

let finalHtml = indexHtml.replace(
  '<link rel="stylesheet" href="./styles.css">',
  () => `<style>\n${stylesCss}\n</style>`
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
console.log(`Built ${outHtmlPath} (${(Buffer.byteLength(finalHtml) / 1024).toFixed(1)} KB, ${orderedFiles.length} modules, 100% procedural)`);
