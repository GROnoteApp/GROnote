import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const htmlParsingSink = /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/;
for (const sink of ['node.innerHTML = value', 'node.outerHTML = value', 'node.insertAdjacentHTML(\'beforeend\', value)', 'document.write(value)']) {
  assert.equal(htmlParsingSink.test(sink), true, 'HTML parsing sink self-test failed: ' + sink);
}
assert.equal(htmlParsingSink.test('node.textContent = value'), false, 'Text-only DOM updates must remain allowed.');
const start = app.indexOf('function setupAutocomplete()');
const end = app.indexOf('function selectPlantName(', start);
assert.ok(start >= 0 && end > start, 'Plant autocomplete implementation must exist.');
const source = app.slice(start, end);

assert.ok(!htmlParsingSink.test(source),
  'Plant autocomplete must not parse saved account data as HTML.');

for (const requirement of [
  'function getPlantSuggestionLibrary()',
  'String(plant.name).trim()',
  'String(value || \'\').trim()',
  'function getSuggestedVarieties(plantName, library)',
  'varietyDropdown.replaceChildren(varietyOptions)',
  'nameDropdown.replaceChildren(plantOptions)',
  'const varietyOptions = document.createDocumentFragment()',
  'const plantOptions = document.createDocumentFragment()',
  'for (const varName of matches)',
  'for (const item of matches)',
  'varietyOptions.append(option)',
  'plantOptions.append(option)',
  'const option = document.createElement(\'button\')',
  'option.textContent = varName',
  'label.textContent = item.name',
  'count.textContent = item.varieties.length + \' saved varieties\'',
  'option.addEventListener(\'click\', () => selectVarietyName(varName))',
  'option.addEventListener(\'click\', () => selectPlantName(item.name))',
  '.slice(0, 10)',
  'window.matchMedia(\'(max-width: 639px)\').matches'
]) {
  assert.ok(source.includes(requirement), 'Missing autocomplete DOM boundary requirement: ' + requirement);
}
assert.ok(!source.includes('matches.forEach(varName =>') && !source.includes('matches.forEach(item =>'),
  'Autocomplete suggestion buttons must be appended by direct iteration.');
assert.ok(source.includes('varieties: [...new Map('),
  'Saved variety values must be normalized and de-duplicated before rendering.');
assert.ok(source.includes('if (isMobileView && (!selectedName || !exactLibraryPlant))'),
  'Mobile variety suggestions must remain gated to an exact saved plant name.');
console.log('Plant autocomplete DOM boundary audit passed.');

// Keep the fragment-based dropdown boundary covered by this audit.
