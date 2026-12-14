import fs from 'node:fs';
import assert from 'node:assert/strict';

const source = fs.readFileSync('app.js', 'utf8');
const start = source.indexOf('function renderPlantLocationControls(');
const end = source.indexOf('async function fetchPlantLocationsFromCloudOrLocal()', start);
assert.ok(start >= 0 && end > start, 'Plant location controls renderer exists.');
const renderer = source.slice(start, end);

for (const [selector, placeholder] of [
  ['plantSelect.replaceChildren(...options);', 'Choose a location'],
  ['filterSelect.replaceChildren(...options);', 'All locations']
]) {
  assert.ok(renderer.includes(selector), selector + ' replaces option nodes safely.');
  assert.ok(renderer.includes('option.value = location;'));
  assert.ok(renderer.includes('option.textContent = location;'));
  assert.ok(renderer.includes('options[0].textContent = \' ' + placeholder + '\';'));
}
assert.ok(renderer.includes('locationTabs.replaceChildren(...locationItems.map(item => {'));
assert.ok(renderer.includes('button.dataset.locationFilter = item.value;'));
assert.ok(renderer.includes('button.textContent = item.label;'));
assert.ok(renderer.includes("button.setAttribute('aria-pressed', String(active));"));
assert.ok(!renderer.includes('plantSelect.innerHTML'));
assert.ok(!renderer.includes('filterSelect.innerHTML'));
assert.ok(!renderer.includes('locationTabs.innerHTML'));

console.log('DOM location selectors and tabs audit passed.');
