import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const jsFiles = [
  'app.js',
  'service-worker.js',
  'tailwind.config.js',
  ...fs.readdirSync(path.join(root, 'scripts'))
    .filter(name => /\\.(?:js|mjs)$/.test(name) && name !== 'security-audit.mjs')
    .map(name => path.join('scripts', name))
];
const jsSources = jsFiles.map(file => ({
  file,
  source: fs.readFileSync(path.join(root, file), 'utf8')
}));

const eventAttributes = [...html.matchAll(/<[^>]+\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*')/gi)];
const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
  .filter(match => !/\bsrc\s*=/.test(match[1]) && match[2].trim());
const styleBlockFindings = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map(match => ({
  line: html.slice(0, match.index).split('\n').length,
  chars: match[1].length
}));
const styleAttributeFindings = [...html.matchAll(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map(match => ({
  line: html.slice(0, match.index).split('\n').length,
  value: (match[1] ?? match[2] ?? '').trim().slice(0, 140)
}));
const styleBlocks = styleBlockFindings.length;
const styleAttributes = styleAttributeFindings.length;
const generatedEventAttributes = jsSources.reduce((total, item) =>
  total + [...item.source.matchAll(/\son[a-z][a-z0-9_-]*\s*=/gi)].length, 0);
const eventAttributeSetters = jsSources.reduce((total, item) =>
  total + [...item.source.matchAll(/\.setAttribute\s*\(\s*['"`]on[a-z][a-z0-9_-]*['"`]/gi)].length, 0);
const htmlSinks = jsSources.reduce((total, item) =>
  total + [...item.source.matchAll(/\.(?:innerHTML|outerHTML)\s*=/g)].length, 0);
const documentWrites = jsSources.reduce((total, item) =>
  total + [...item.source.matchAll(/document\.write\s*\(/g)].length, 0);
const domHtmlPatterns = [
  { label: 'innerHTML assignment', pattern: /\.innerHTML\s*=/g },
  { label: 'outerHTML assignment', pattern: /\.outerHTML\s*=/g },
  { label: 'insertAdjacentHTML()', pattern: /\.insertAdjacentHTML\s*\(/g },
  { label: 'document.write()', pattern: /document\.write\s*\(/g }
];
const domHtmlFindings = jsSources.flatMap(item => domHtmlPatterns.flatMap(({ label, pattern }) =>
  [...item.source.matchAll(pattern)].map(match => {
    const line = item.source.slice(0, match.index).split('\n').length;
    const sourceLine = item.source.split('\n')[line - 1]?.trim() || '';
    return { file: item.file, line, label, sourceLine: sourceLine.slice(0, 180) };
  })
));
const forbidden = [];
const cspMeta = html.match(/<meta[^>]+http-equiv="Content-Security-Policy"[^>]+content="([^"]+)"/i);
const scriptSrc = cspMeta?.[1].split(';').map(value => value.trim()).find(value => value.startsWith('script-src '));
if (eventAttributes.length) forbidden.push('index.html: inline event-handler attributes (' + eventAttributes.length + ')');
if (!scriptSrc) forbidden.push('index.html: missing script-src directive in Content Security Policy');
else if (/'unsafe-inline'/.test(scriptSrc)) forbidden.push('index.html: script-src must not allow unsafe-inline');
for (const item of jsSources) {
  if (/\beval\s*\(/.test(item.source)) forbidden.push(item.file + ': eval()');
  if (/\bnew\s+Function\s*\(/.test(item.source)) forbidden.push(item.file + ': new Function()');
  if (/javascript\s*:/i.test(item.source)) forbidden.push(item.file + ': javascript: URL');
}
if (/javascript\s*:/i.test(html)) forbidden.push('index.html: javascript: URL');

console.log('GROnote security audit summary');
console.log('HTML inline event attributes: ' + eventAttributes.length);
console.log('Generated-JS event attribute patterns: ' + generatedEventAttributes);
console.log('Dynamic setAttribute event handlers: ' + eventAttributeSetters);
console.log('Inline script blocks: ' + inlineScripts.length);
console.log('Inline style blocks: ' + styleBlocks);
for (const finding of styleBlockFindings) {
  console.log('- index.html:' + finding.line + ' [style block, ' + finding.chars + ' characters]');
}
console.log('Inline style attributes: ' + styleAttributes);
for (const finding of styleAttributeFindings) {
  console.log('- index.html:' + finding.line + ' [style attribute] ' + finding.value);
}
console.log('innerHTML/outerHTML assignments: ' + htmlSinks);
console.log('document.write() calls: ' + documentWrites);
console.log('DOM HTML insertion locations: ' + domHtmlFindings.length);
for (const finding of domHtmlFindings) {
  console.log('- ' + finding.file + ':' + finding.line + ' [' + finding.label + '] ' + finding.sourceLine);
}
console.log('JavaScript files syntax-checked by workflow: ' + jsSources.length);
if (eventAttributes.length || generatedEventAttributes || eventAttributeSetters || styleBlocks || styleAttributes || htmlSinks || documentWrites || domHtmlFindings.length) {
  console.log('NOTE: Remaining legacy patterns are reported for planned remediation; this audit does not treat them as confirmed vulnerabilities.');
}
if (inlineScripts.length) forbidden.push('index.html: inline executable script block');
if (forbidden.length) {
  console.error('Security audit failures:');
  for (const issue of forbidden) console.error('- ' + issue);
  process.exitCode = 1;
} else {
  console.log('No prohibited inline scripts, eval(), new Function(), or javascript: URLs detected.');
}
