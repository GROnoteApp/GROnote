import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('function setupAutocomplete() {');
const end = app.indexOf('\n        function ', start + 30);
assert.ok(start >= 0 && end > start, 'Plant autocomplete setup must exist.');
const setup = app.slice(start, end);
assert.ok(setup.includes('function getSuggestedVarieties(plantName, library) {'),
  'Variety suggestions must accept the library snapshot supplied by the caller.');
assert.ok(!setup.slice(setup.indexOf('function getSuggestedVarieties'), setup.indexOf('function renderVarietySuggestions'))
  .includes('getPlantSuggestionLibrary()'),
  'Variety lookup must not rebuild the personal library.');
assert.ok(setup.includes('function renderVarietySuggestions(showAll = false, library = getPlantSuggestionLibrary()) {'),
  'Variety rendering must build one library snapshot when no snapshot is supplied.');
assert.ok(setup.includes('const exactLibraryPlant = library.some(item =>') &&
  setup.includes('const savedVarieties = getSuggestedVarieties(selectedName, library);'),
  'Mobile exact-name checks and variety suggestions must share the same snapshot.');
assert.ok(setup.includes('const library = getPlantSuggestionLibrary();') &&
  setup.includes('renderVarietySuggestions(true, library);'),
  'The plant-name input handler must reuse its snapshot when refreshing varieties.');
assert.equal((setup.match(/getPlantSuggestionLibrary\(\)/g) || []).length, 3,
  'The library builder declaration and the two snapshot-building call sites must remain explicit.');
console.log('Plant autocomplete reuses one personal-library snapshot per input update.');
