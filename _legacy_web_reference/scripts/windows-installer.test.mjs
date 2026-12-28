import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist']);
const WIN_SCRIPT_EXTS = new Set(['.bat', '.cmd', '.ps1']);

function collectWindowsScripts(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      collectWindowsScripts(path.join(dir, entry.name), out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (WIN_SCRIPT_EXTS.has(ext)) {
        out.push(path.join(dir, entry.name));
      }
    }
  }
  return out;
}

function rel(filePath) {
  return path.relative(rootDir, filePath).replace(/\\/g, '/');
}

function stripQuotedAndEscapedBatch(line) {
  return line
    .replace(/"[^"]*"/g, '""')
    .replace(/\^./g, '');
}

function extractPowerShellFunctionBody(source, fnName) {
  const fnRe = new RegExp(`function\\s+${fnName}\\b`, 'i');
  const match = fnRe.exec(source);
  assert.ok(match, `Expected PowerShell function ${fnName} to exist`);
  const braceStart = source.indexOf('{', match.index);
  assert.ok(braceStart !== -1, `Expected opening brace for ${fnName}`);

  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  for (let i = braceStart; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'" && next === "'") {
        i++;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '`') {
        i++;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (ch === '#') {
      inLineComment = true;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(braceStart + 1, i);
    }
  }
  assert.fail(`Unclosed braces in PowerShell function ${fnName}`);
}

function psPatternToRegExp(rawPattern, caseSensitive = false) {
  let pat = rawPattern.replace(/''/g, "'");
  let flags = caseSensitive ? '' : 'i';
  const inlineFlagMatch = /^\(\?([imsx-]+)\)/.exec(pat);
  if (inlineFlagMatch) {
    const spec = inlineFlagMatch[1];
    if (spec.includes('-i')) flags = '';
    else if (spec.includes('i')) flags = 'i';
    pat = pat.slice(inlineFlagMatch[0].length);
  }
  return new RegExp(pat, flags);
}

function extractVbAudioValidator(ps1Source) {
  const body = extractPowerShellFunctionBody(ps1Source, 'Test-VbAudioAuthenticodeSignature');

  // Verify the Authenticode Status guard requires 'Valid'
  const hasEqValid = /Status\s+-eq\s+['"]Valid['"]/i.test(body);
  const hasNeValidGuard = /Status\s+-ne\s+['"]Valid['"][\s\S]{0,160}?return\s+\$false/i.test(body);
  assert.ok(
    hasEqValid || hasNeValidGuard,
    "Test-VbAudioAuthenticodeSignature must enforce Status -eq 'Valid' (or reject Status -ne 'Valid' with return $false)"
  );

  // Resolve any string variable assignments declared inside the function or script scope
  const varPatterns = new Map();
  const assignRe = /\$(?:script:)?([A-Za-z_]\w*)\s*=\s*'((?:''|[^'])*)'/g;
  let m;
  while ((m = assignRe.exec(ps1Source)) !== null) {
    varPatterns.set(m[1], m[2]);
  }
  while ((m = assignRe.exec(body)) !== null) {
    varPatterns.set(m[1], m[2]);
  }

  const positiveRegexes = [];
  const negativeRegexes = [];

  const literalMatchRe = /-(?:[ci])?(notmatch|match)\s*'((?:''|[^'])*)'/gi;
  while ((m = literalMatchRe.exec(body)) !== null) {
    const caseSensitive = /^-(?:c)(?:notmatch|match)/i.test(m[0]);
    const isNeg = m[1].toLowerCase() === 'notmatch';
    const re = psPatternToRegExp(m[2], caseSensitive);
    if (isNeg) negativeRegexes.push(re);
    else positiveRegexes.push(re);
  }

  const doubleQuoteMatchRe = /-(?:[ci])?(notmatch|match)\s*"([^"]*)"/gi;
  while ((m = doubleQuoteMatchRe.exec(body)) !== null) {
    const caseSensitive = /^-(?:c)(?:notmatch|match)/i.test(m[0]);
    const isNeg = m[1].toLowerCase() === 'notmatch';
    const re = psPatternToRegExp(m[2], caseSensitive);
    if (isNeg) negativeRegexes.push(re);
    else positiveRegexes.push(re);
  }

  const varMatchRe = /-(?:[ci])?(notmatch|match)\s*\$(?:script:)?([A-Za-z_]\w*)/gi;
  while ((m = varMatchRe.exec(body)) !== null) {
    const val = varPatterns.get(m[2]);
    if (val !== undefined) {
      const caseSensitive = /^-(?:c)(?:notmatch|match)/i.test(m[0]);
      const isNeg = m[1].toLowerCase() === 'notmatch';
      const re = psPatternToRegExp(val, caseSensitive);
      if (isNeg) negativeRegexes.push(re);
      else positiveRegexes.push(re);
    }
  }

  const allRegexes = [...positiveRegexes, ...negativeRegexes];
  assert.ok(
    allRegexes.length > 0,
    'Expected to extract at least one Authenticode subject regex from Test-VbAudioAuthenticodeSignature'
  );

  // If the function only uses -notmatch to reject non-matching subjects, invert the semantics.
  return function validateCert({ status, subject }) {
    if (status !== 'Valid' || !subject) return false;
    if (positiveRegexes.length > 0) {
      return positiveRegexes.some((re) => re.test(subject));
    }
    return negativeRegexes.every((re) => re.test(subject));
  };
}

test('.gitattributes enforces CRLF line endings for Windows scripts', () => {
  const gitattrsPath = path.join(rootDir, '.gitattributes');
  assert.ok(fs.existsSync(gitattrsPath), '.gitattributes must exist at repo root');
  const content = fs.readFileSync(gitattrsPath, 'utf8');

  assert.match(content, /^\*\.bat\s+.*\beol=crlf\b/im, '.gitattributes must enforce eol=crlf for *.bat');
  assert.match(content, /^\*\.cmd\s+.*\beol=crlf\b/im, '.gitattributes must enforce eol=crlf for *.cmd');
  assert.match(content, /^\*\.ps1\s+.*\beol=crlf\b/im, '.gitattributes must enforce eol=crlf for *.ps1');
});

test('all .bat, .cmd, and .ps1 scripts use pure CRLF endings and batch scripts are cmd.exe-safe', () => {
  const scripts = collectWindowsScripts(rootDir);
  const batScripts = scripts.filter((p) => ['.bat', '.cmd'].includes(path.extname(p).toLowerCase()));
  const ps1Scripts = scripts.filter((p) => path.extname(p).toLowerCase() === '.ps1');

  assert.ok(batScripts.length >= 2, `Expected at least 2 .bat/.cmd scripts, found ${batScripts.length}`);
  assert.ok(ps1Scripts.length >= 2, `Expected at least 2 .ps1 scripts, found ${ps1Scripts.length}`);

  for (const scriptPath of scripts) {
    const raw = fs.readFileSync(scriptPath, 'utf8');
    const bareLfMatches = raw.match(/(?<!\r)\n/g) || [];
    const bareCrMatches = raw.match(/\r(?!\n)/g) || [];
    assert.equal(bareLfMatches.length, 0, `${rel(scriptPath)} contains ${bareLfMatches.length} bare LF line endings`);
    assert.equal(bareCrMatches.length, 0, `${rel(scriptPath)} contains ${bareCrMatches.length} bare CR line endings`);
  }

  for (const batPath of batScripts) {
    const name = rel(batPath);
    const content = fs.readFileSync(batPath, 'utf8');
    const lines = content.split('\r\n');

    assert.match(
      content,
      /^\s*setlocal\s+disabledelayedexpansion\b/im,
      `${name} must use setlocal disabledelayedexpansion`
    );
    assert.doesNotMatch(
      content,
      /^\s*setlocal\s+enabledelayedexpansion\b/im,
      `${name} must not use setlocal enabledelayedexpansion`
    );

    let parenDepth = 0;
    for (let i = 0; i < lines.length; i++) {
      const lineNo = i + 1;
      const line = lines[i];
      const trimmed = line.trim();
      if (!trimmed || /^rem(\s|$)/i.test(trimmed) || /^::/.test(trimmed)) continue;

      // Check unescaped &, |, <, > on unquoted echo lines
      const echoMatch = /^@?echo(?:\.|\s+)(.*)$/i.exec(trimmed);
      if (echoMatch && !/^(off|on)$/i.test(echoMatch[1].trim())) {
        const sanitizedEcho = stripQuotedAndEscapedBatch(echoMatch[1]);
        assert.doesNotMatch(
          sanitizedEcho,
          /[&|<>]/,
          `${name}:${lineNo} has unescaped &, |, <, or > on unquoted echo line: ${line}`
        );
      }

      // Track if (...) / else (...) blocks and reject unescaped parens inside block bodies
      const sanitized = stripQuotedAndEscapedBatch(trimmed);
      const isCloseElseOpen = /^\)\s*else\b.*\($/i.test(sanitized);
      const isBlockClose = sanitized === ')';
      const isIfOrElseOpen = /^(?:if|else)\b.*\($/i.test(sanitized);

      if (parenDepth > 0 && !isCloseElseOpen && !isBlockClose) {
        if (isIfOrElseOpen) {
          // Allow balanced nested structural opener only if it contains no extra stray parens
          const opens = (sanitized.match(/\(/g) || []).length;
          const closes = (sanitized.match(/\)/g) || []).length;
          assert.equal(
            opens - closes,
            1,
            `${name}:${lineNo} has unbalanced unescaped parenthesis inside if/else block: ${line}`
          );
          parenDepth += 1;
        } else {
          assert.doesNotMatch(
            sanitized,
            /[()]/,
            `${name}:${lineNo} has unescaped '(' or ')' inside if/else block: ${line}`
          );
        }
        continue;
      }

      if (isCloseElseOpen) {
        assert.ok(parenDepth > 0, `${name}:${lineNo} unmatched ') else ('`);
      } else if (isBlockClose) {
        parenDepth = Math.max(0, parenDepth - 1);
      } else if (isIfOrElseOpen) {
        parenDepth += 1;
      }
    }

    assert.equal(parenDepth, 0, `${name} has unclosed if/else parenthesis block(s)`);
  }
});

test('Test-VbAudioAuthenticodeSignature verifies live French EV cert and rejects spoofed or invalid certs', () => {
  const ps1Path = path.join(rootDir, 'app', 'audio-router', 'install-virtual-driver.ps1');
  const ps1 = fs.readFileSync(ps1Path, 'utf8');
  const validateCert = extractVbAudioValidator(ps1);

  // Live French EV cert
  assert.equal(
    validateCert({
      status: 'Valid',
      subject:
        'CN=BUREL VINCENT Entrepreneur individuel, O=BUREL VINCENT Entrepreneur individuel, L=Prechac, C=FR, SERIALNUMBER=423 734 177, OID.2.5.4.15=Private Organization, OID.1.3.6.1.4.1.311.60.2.1.3=FR',
    }),
    true,
    'Live French EV certificate for BUREL VINCENT (SERIALNUMBER=423 734 177) must PASS'
  );

  // Legacy VB-Audio Software cert
  assert.equal(
    validateCert({
      status: 'Valid',
      subject: 'CN=VB-Audio Software, O=VB-Audio Software, C=FR',
    }),
    true,
    'Legacy VB-Audio Software certificate must PASS'
  );

  // Vincent Burel cert
  assert.equal(
    validateCert({
      status: 'Valid',
      subject: 'CN=Vincent Burel',
    }),
    true,
    'CN=Vincent Burel certificate must PASS'
  );

  // Tampered hash with valid subject
  assert.equal(
    validateCert({
      status: 'HashMismatch',
      subject: 'CN=BUREL VINCENT Entrepreneur individuel, SERIALNUMBER=423 734 177',
    }),
    false,
    'HashMismatch must FAIL even with valid subject'
  );

  // Unsigned / UnknownError
  assert.equal(
    validateCert({
      status: 'NotSigned',
      subject: '',
    }),
    false,
    'NotSigned must FAIL'
  );
  assert.equal(
    validateCert({
      status: 'UnknownError',
      subject: 'CN=VB-Audio Software, O=VB-Audio Software, C=FR',
    }),
    false,
    'UnknownError must FAIL'
  );

  // Valid signature from attacker
  assert.equal(
    validateCert({
      status: 'Valid',
      subject: 'CN=Malicious Audio Corp, SERIALNUMBER=111 222 333',
    }),
    false,
    'Valid cert from untrusted publisher must FAIL'
  );
});

test('win-audio-router.ps1 defines 24-byte PropVariant, calls PropVariantClear, supports recover, and matches bridge endpoints', () => {
  const routerPath = path.join(rootDir, 'app', 'audio-router', 'win-audio-router.ps1');
  const router = fs.readFileSync(routerPath, 'utf8');

  assert.match(
    router,
    /\[StructLayout\([^)]*LayoutKind\.Explicit[^)]*Size\s*=\s*24[^)]*\)\]\s*internal\s+struct\s+PropVariant\b/s,
    'PropVariant struct must declare LayoutKind.Explicit and Size = 24 for x64 COM safety'
  );
  assert.match(router, /\bPropVariantClear\b/, 'win-audio-router.ps1 must invoke PropVariantClear to avoid COM string leaks');
  assert.match(router, /ValidateSet\([^)]*'recover'[^)]*\)/i, "win-audio-router.ps1 ValidateSet must include 'recover'");
  assert.match(router, /'recover'\s*\{/i, "win-audio-router.ps1 switch must implement 'recover' action");

  const low = router.toLowerCase();
  assert.ok(low.includes('cable input'), 'win-audio-router.ps1 must match "cable input"');
  assert.ok(low.includes('cable output'), 'win-audio-router.ps1 must match "cable output"');
  assert.ok(low.includes('voicemeeter out'), 'win-audio-router.ps1 must match "voicemeeter out"');
});

test('app/desktop/main.cjs wires speaker auto-restore on exit/signals and startup stale-lock recovery', () => {
  const mainPath = path.join(rootDir, 'app', 'desktop', 'main.cjs');
  const endpointsPath = path.join(rootDir, 'app', 'desktop', 'windows-audio-endpoints.cjs');
  const mainCjs = fs.readFileSync(mainPath, 'utf8');
  const endpointsCjs = fs.readFileSync(endpointsPath, 'utf8');

  for (const event of ['before-quit', 'window-all-closed']) {
    const re = new RegExp(`app\\.on\\(['"]${event}['"][\\s\\S]{0,450}?restoreWinAudioSync\\s*\\(`, 'm');
    assert.match(mainCjs, re, `app/desktop/main.cjs must call restoreWinAudioSync() on app '${event}'`);
  }

  for (const sig of ['SIGINT', 'SIGTERM']) {
    const re = new RegExp(`process\\.on\\(['"]${sig}['"][\\s\\S]{0,450}?restoreWinAudioSync\\s*\\(`, 'm');
    assert.match(mainCjs, re, `app/desktop/main.cjs must call restoreWinAudioSync() on process '${sig}'`);
  }

  assert.match(
    mainCjs,
    /recoverOnStartup\s*\(|['"]recover['"]/,
    "app/desktop/main.cjs must invoke startup stale-lock recovery"
  );
  assert.match(
    endpointsCjs,
    /['"]recover['"]/,
    "app/desktop/windows-audio-endpoints.cjs must invoke -Action recover on stale sentinel"
  );
});

test('orphaned assets and unsigned virtual driver stub are purged', () => {
  assert.equal(fs.existsSync(path.join(rootDir, 'public')), false, 'public/ must be purged');
  assert.equal(fs.existsSync(path.join(rootDir, 'src')), false, 'src/ must be purged');
  assert.equal(fs.existsSync(path.join(rootDir, 'metadata.json')), false, 'metadata.json must be purged');
  assert.equal(
    fs.existsSync(path.join(rootDir, 'app', 'audio-router', 'driver', 'SonoraVirtualAudio.inf')),
    false,
    'app/audio-router/driver/SonoraVirtualAudio.inf stub must be purged'
  );
});
