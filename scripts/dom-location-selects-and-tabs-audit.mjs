import fs from 'node:fs';
import assert from 'node:assert/strict';

const source = fs.readFileSync('app.js', 'utf8');
const start = source.indexOf('function renderPlantLocationControls(');
const end = source.indexOf('async function fetchPlantLocationsFromCloudOrLocal()', start);
assert.ok(start >= 0 && end > start, 'Plant location controls renderer exists.');
const renderer = source.slice(start, end);

for (const [selector, placeholder] of [
  ['plantSelect.replaceChildren(options);', 'Choose a location'],
  ['filterSelect.replaceChildren(options);', 'All locations']
]) {
  assert.ok(renderer.includes(selector), selector + ' replaces option nodes safely.');
  assert.ok(renderer.includes('option.value = location;'));
  assert.ok(renderer.includes('option.textContent = location;'));
  assert.ok(renderer.includes("placeholder.textContent = '" + placeholder + "';"));
  assert.ok(renderer.includes("options.append(placeholder);"));
  assert.ok(renderer.includes("for (const location of " + (selector.startsWith('plantSelect') ? "plantLocations" : "availableLocations") + ") {"));
  assert.ok(renderer.includes("options.append(option);"));
}
assert.ok(renderer.includes('locationTabs.replaceChildren(buttons);'));
assert.ok(renderer.includes("allButton.textContent = 'All';"));
assert.ok(renderer.includes('for (const location of availableLocations) {'));
assert.ok(renderer.includes('button.dataset.locationFilter = location;'));
assert.ok(renderer.includes('button.textContent = location;'));
assert.ok(renderer.includes('buttons.append(button);'));
assert.ok(renderer.includes("button.setAttribute('aria-pressed', String(active));"));
assert.ok(!renderer.includes('plantSelect.innerHTML'));
assert.ok(!renderer.includes('filterSelect.innerHTML'));
assert.ok(!renderer.includes('locationTabs.innerHTML'));
assert.ok(!renderer.includes('plantLocations.map(') &&
  !renderer.includes('availableLocations.map(') &&
  !renderer.includes('locationItems.map('));

console.log('DOM location selectors and tabs audit passed.');
