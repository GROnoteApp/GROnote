import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const warnings = [];
const read = (name) => {
  const file = path.join(root, name);
  if (!fs.existsSync(file)) {
    failures.push(`Required file is missing: ${name}`);
    return '';
  }
  return fs.readFileSync(file, 'utf8');
};
const count = (source, pattern) => [...source.matchAll(pattern)].length;
const report = (label, value) => console.log(`  ${label}: ${value}`);
const withinBaseline = (label, actual, maximum) => {
  report(label, `${actual} (baseline ceiling: ${maximum})`);
  if (actual > maximum) failures.push(`${label} increased above its reviewed baseline (${actual} > ${maximum}).`);
};

console.log('GROnote static security audit');

const html = read('index.html');
const app = read('app.js');
const serviceWorker = read('service-worker.js');
const headers = read('_headers');

const inlineScripts = count(html, /<script\\b(?![^>]*\\bsrc\\s*=)[^>]*>/gi);
report('Inline script blocks in index.html', inlineScripts);
if (inlineScripts !== 0) failures.push('index.html must not add inline script blocks.');

withinBaseline(
  'Inline event attributes in index.html',
  count(html, /\\son(?:click|change|input|submit|keydown|keyup|focus|blur|load|error|pointerdown|pointermove|pointerup|pointercancel)\\s*=/gi),
  82
);
withinBaseline('Inline style blocks in index.html', count(html, /<style\\b/gi), 113);
withinBaseline('Inline style attributes in index.html', count(html, /\\sstyle\\s*=\\s*(?:"[^"]*"|'[^']*')/gi), 107);
withinBaseline(
  'Event attributes in generated app.js markup',
  count(app, /\\son(?:click|change|input|submit|keydown|keyup|focus|blur|pointerdown|pointermove|pointerup|pointercancel)\\s*=/gi),
  30
);

const jsFiles = ['app.js', 'service-worker.js'];
const scriptsDir = path.join(root, 'scripts');
if (fs.existsSync(scriptsDir)) {
  for (const name of fs.readdirSync(scriptsDir)) {
    if (name.endsWith('.js')) jsFiles.push(path.join('scripts', name));
  }
}
for (const file of jsFiles) {
  const result = spawnSync(process.execPath, ['--check', path.join(root, file)], { encoding: 'utf8' });
  if (result.status !== 0) {
    failures.push(`JavaScript syntax check failed for ${file}: ${(result.stderr || result.stdout).trim()}`);
  }
}
report('JavaScript files syntax-checked', jsFiles.length);

const sourceFiles = [...jsFiles, 'scripts/build-site.mjs'].map(read).join('\\n');
const evalCalls = count(sourceFiles, /\\beval\\s*\\(/g);
const functionConstructors = count(sourceFiles, /\\bnew\\s+Function\\s*\\(/g);
const javascriptUrls = count(sourceFiles + html, /javascript\\s*:/gi);
report('eval() calls', evalCalls);
report('new Function() calls', functionConstructors);
report('javascript: URL occurrences', javascriptUrls);
if (evalCalls) failures.push('Avoid eval() in application JavaScript.');
if (functionConstructors) failures.push('Avoid new Function() in application JavaScript.');
if (javascriptUrls) failures.push('Review javascript: URL occurrences.');

const cspLine = headers.split(/\\r?\\n/).find(line => /Content-Security-Policy:/i.test(line)) || '';
for (const directive of ['default-src', 'object-src', 'base-uri', 'form-action', 'script-src']) {
  if (!cspLine.toLowerCase().includes(directive)) failures.push(`CSP is missing the ${directive} directive.`);
}
if (/'unsafe-eval'/i.test(cspLine)) failures.push("CSP must not allow 'unsafe-eval'.");
if (/'unsafe-inline'/i.test(cspLine)) warnings.push("CSP still allows 'unsafe-inline'; retain this until inline handlers and styles have been removed and tested.");

const localScriptRefs = [
  ...html.matchAll(/<script\\b[^>]*\\bsrc=["']([^"']+)["']/gi),
  ...serviceWorker.matchAll(/["'](\\.\\/[^"']+\\.js(?:\\?[^"']*)?)["']/g)
].map(match => match[1]);
const checkedRefs = new Set();
for (const ref of localScriptRefs) {
  if (/^https?:\\/\\//i.test(ref)) continue;
  const relative = decodeURIComponent(ref.split('?')[0].replace(/^\\.\\//, ''));
  if (!relative || checkedRefs.has(relative)) continue;
  checkedRefs.add(relative);
  if (!fs.existsSync(path.join(root, relative))) failures.push(`Local JavaScript reference does not exist: ${ref}`);
}
report('Local JavaScript references checked', checkedRefs.size);

report('innerHTML assignments (review metric)', count(sourceFiles, /\\.innerHTML\\s*=/g));
report('outerHTML assignments (review metric)', count(sourceFiles, /\\.outerHTML\\s*=/g));
report('document.write calls (review metric)', count(sourceFiles, /document\\.write\\s*\\(/g));

for (const warning of warnings) console.warn(`WARNING: ${warning}`);
if (failures.length) {
  for (const failure of failures) console.error(`FAIL: ${failure}`);
  console.error(`Security audit failed with ${failures.length} issue(s).`);
  process.exitCode = 1;
} else {
  console.log('Security audit passed.');
}
