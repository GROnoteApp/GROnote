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
  "const name = String(plant.name || '').trim()",
  'String(value || \'\').trim()',
  'function getSuggestedVarieties(plantName, library)',
  'varietyDropdown.replaceChildren(varietyOptions)',
  'nameDropdown.replaceChildren(plantOptions)',
  'const varietyOptions = document.createDocumentFragment()',
  'const plantOptions = document.createDocumentFragment()',
  'for (const varName of savedVarieties)',
  'for (const item of library)',
  'varietyOptions.append(option)',
  'plantOptions.append(option)',
  'const option = document.createElement(\'button\')',
  'option.textContent = varName',
  'label.textContent = item.name',
  'count.textContent = item.varieties.length + \' saved varieties\'',
  'option.addEventListener(\'click\', () => selectVarietyName(varName))',
  'option.addEventListener(\'click\', () => selectPlantName(item.name))',
  'if (varietyMatchCount >= 10) break;',
  'if (plantMatchCount >= 10) break;',
  'varietyMatchCount++;',
  'plantMatchCount++;',
  'window.matchMedia(\'(max-width: 639px)\').matches'
]) {
  assert.ok(source.includes(requirement), 'Missing autocomplete DOM boundary requirement: ' + requirement);
}
assert.ok(source.includes('const library = [];') &&
  source.includes('for (const plant of getPersonalPlantLibrary()) {') &&
  source.includes('const varietyByKey = new Map();') &&
  source.includes('for (const value of (Array.isArray(plant.varieties) ? plant.varieties : [])) {') &&
  source.includes('varietyByKey.set(variety.toLocaleLowerCase(), variety);') &&
  source.includes('for (const variety of varietyByKey.values()) varieties.push(variety);') &&
  source.includes('library.push({ name, varieties });'),
  'Saved plant names and case-insensitive varieties must be normalized and de-duplicated in direct passes.');
assert.ok(!source.includes('.filter(plant => String(plant.name') &&
  !source.includes('.map(plant => ({') &&
  !source.includes('varieties: [...new Map('),
  'Autocomplete library construction must not allocate chained filter/map/Map arrays.');
function optimizedLibrary(plants) {
  const library = [];
  for (const plant of plants) {
    const name = String(plant.name || '').trim();
    if (!name) continue;
    const varieties = [];
    const byKey = new Map();
    for (const value of (Array.isArray(plant.varieties) ? plant.varieties : [])) {
      const variety = String(value || '').trim();
      if (!variety) continue;
      byKey.set(variety.toLocaleLowerCase(), variety);
    }
    for (const variety of byKey.values()) varieties.push(variety);
    library.push({ name, varieties });
  }
  return library;
}
function legacyLibrary(plants) {
  return plants
    .filter(plant => String(plant.name || '').trim())
    .map(plant => ({
      name: String(plant.name).trim(),
      varieties: [...new Map((plant.varieties || [])
        .map(value => String(value || '').trim())
        .filter(Boolean)
        .map(value => [value.toLocaleLowerCase(), value])).values()]
    }));
}
for (const fixture of [
  [
    { name: 'Tomato', varieties: ['Cherry', ' Beefsteak ', 'cherry', '', null, 'BEEFSTEAK'] },
    { name: '  ', varieties: ['Ignored'] },
    { name: 'Cucumber', varieties: ['Quick Snack', 'quick snack', 'Mini'] }
  ],
  [{ name: 'Pepper', varieties: [] }],
  []
]) assert.deepEqual(optimizedLibrary(fixture), legacyLibrary(fixture));
assert.ok(!source.includes('savedVarieties.filter(') &&
  !source.includes('library.filter(item =>') &&
  !source.includes('.slice(0, 10)'),
  'Autocomplete filtering must not allocate filtered or sliced result arrays.');
function directLimit(values, predicate, limit = 10) {
  const result = [];
  for (const value of values) {
    if (!predicate(value)) continue;
    if (result.length >= limit) break;
    result.push(value);
  }
  return result;
}
function legacyLimit(values, predicate, limit = 10) {
  return values.filter(predicate).slice(0, limit);
}
const plantSuggestions = Array.from({length:25},(_,index)=>({
  name:'Plant '+index,
  varieties:['Variety '+index]
}));
for (const query of ['plant 1','plant','plant 2','missing']) {
  const predicate = item => item.name.toLocaleLowerCase().includes(query);
  assert.deepEqual(directLimit(plantSuggestions,predicate),legacyLimit(plantSuggestions,predicate));
}
const varietySuggestions = Array.from({length:25},(_,index)=>'Variety '+index);
for (const query of ['variety 1','variety','missing']) {
  const predicate = value => value.toLocaleLowerCase().includes(query);
  assert.deepEqual(directLimit(varietySuggestions,predicate),legacyLimit(varietySuggestions,predicate));
}
assert.ok(source.includes('if (isMobileView && (!selectedName || !exactLibraryPlant))'),
  'Mobile variety suggestions must remain gated to an exact saved plant name.');
console.log('Plant autocomplete DOM boundary audit passed.');
