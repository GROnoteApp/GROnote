import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf('function renderMultisowContainerRows(plant)');
const end = app.indexOf('function toggleGerminationSection()', start);
assert.ok(start >= 0 && end > start, 'Multi-sow row renderer must exist.');
const source = app.slice(start, end);

assert.ok(!/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(source),
  'Multi-sow rows must not parse HTML strings.');
for (const requirement of [
  "heading.textContent = data.label + ' ' + state.index",
  "status.textContent = 'Seedlings ' + remaining",
  "germinationInput.setAttribute('data-ms-germ', String(state.index))",
  "removedInput.setAttribute('data-ms-thin', String(state.index))",
  "germinationInput.max = String(seedLimit)",
  "removedInput.max = String(remaining)",
  "germinationControl.textContent = 'Complete'",
  "const fragment = document.createDocumentFragment()",
  "fragment.append(row)",
  "host.replaceChildren(fragment)"
]) {
  assert.ok(source.includes(requirement), 'Missing multi-sow DOM requirement: ' + requirement);
}
assert.ok(source.includes("germinationInput.type = 'number'"));
assert.ok(source.includes("removedInput.type = 'number'"));
assert.ok(source.includes("germinationInput.min = '0'"));
assert.ok(source.includes("removedInput.min = '0'"));
console.log('Multi-sow container DOM rendering audit passed.');
