import fs from 'node:fs';
import assert from 'node:assert/strict';

const source = fs.readFileSync(new URL('./inline-12.js', import.meta.url), 'utf8');
const closeHandler = source.match(/details\.querySelectorAll\('\.plant-picker-close'\)\.forEach\(closeButton => \{([\s\S]*?)\n        \}\);/);
assert.ok(closeHandler, 'Growing picker close-button setup must remain present.');
assert.match(closeHandler[1], /closeButton\.type\s*=\s*['"]button['"]/,
  'Growing picker close controls must not submit their parent form.');
assert.match(closeHandler[1], /closeButton\.addEventListener\(['"]click['"],\s*event\s*=>\s*\{/,
  'Growing picker close controls must use addEventListener.');
assert.doesNotMatch(closeHandler[1], /\.onclick\s*=/,
  'Growing picker close controls must not assign inline event-handler properties.');
assert.match(closeHandler[1], /event\.preventDefault\(\)/,
  'Close controls must prevent the default button action.');
assert.match(closeHandler[1], /event\.stopPropagation\(\)/,
  'Close controls must not toggle the containing picker.');
assert.match(closeHandler[1], /details\.open\s*=\s*false/,
  'Close controls must close the picker.');
assert.match(closeHandler[1], /details\.querySelector\('summary'\)\?\.focus\(\)/,
  'Focus must return to the picker summary after closing.');
console.log('Growing picker close-handler regression checks passed.');
