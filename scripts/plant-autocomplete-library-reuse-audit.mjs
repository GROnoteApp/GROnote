import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('function setupAutocomplete() {');
const end = app.indexOf('\n        function ', start + 30);
assert.ok(start >= 0 && end > start, 'Plant autocomplete setup must exist.');
const setup = app.slice(start, end);
const varietyLookupStart = setup.indexOf('function getSuggestedVarieties(plantName, library) {');
const varietyLookupEnd = setup.indexOf('function renderVarietySuggestions', varietyLookupStart);
const varietyLookup = setup.slice(varietyLookupStart, varietyLookupEnd);
assert.ok(varietyLookup.includes('const varietiesByName = new Map();') &&
  varietyLookup.includes('for (const item of library) {') &&
  varietyLookup.includes('if (!item.name.toLocaleLowerCase().includes(normalized)) continue;') &&
  varietyLookup.includes('for (const variety of item.varieties) {') &&
  varietyLookup.includes('varietiesByName.set(variety.toLocaleLowerCase(), variety);') &&
  varietyLookup.includes('for (const variety of varietiesByName.values()) suggestedVarieties.push(variety);'),
  'Partial-name variety suggestions must be deduplicated in direct iteration while retaining the last spelling.');
assert.ok(!varietyLookup.includes('library.filter(') &&
  !varietyLookup.includes('flatMap(') &&
  !varietyLookup.includes('.map('),
  'Partial-name variety lookup must not allocate chained filter/flatMap/map arrays.');
function optimizedSuggestions(plantName, library) {
  const normalized = String(plantName || '').trim().toLocaleLowerCase();
  if (!normalized) return [];
  const exact = library.find(item => item.name.toLocaleLowerCase() === normalized);
  if (exact) return exact.varieties;
  const byName = new Map();
  for (const item of library) {
    if (!item.name.toLocaleLowerCase().includes(normalized)) continue;
    for (const variety of item.varieties) byName.set(variety.toLocaleLowerCase(), variety);
  }
  const result = [];
  for (const variety of byName.values()) result.push(variety);
  return result;
}
function legacySuggestions(plantName, library) {
  const normalized = String(plantName || '').trim().toLocaleLowerCase();
  if (!normalized) return [];
  const exact = library.find(item => item.name.toLocaleLowerCase() === normalized);
  if (exact) return exact.varieties;
  const matches = library.filter(item => item.name.toLocaleLowerCase().includes(normalized));
  return [...new Map(matches.flatMap(item => item.varieties)
    .map(value => [value.toLocaleLowerCase(), value])).values()];
}
const suggestionFixtures = [
  {
    query: 'tom',
    library: [
      {name:'Tomato Cherry',varieties:['Sweet 100','Sungold','sweet 100']},
      {name:'Tomato Beef',varieties:['Beefsteak','Roma']},
      {name:'Cucumber',varieties:['Mini']}
    ]
  },
  {
    query: 'tomato cherry',
    library: [{name:'Tomato Cherry',varieties:['Cherry','Cherry Red']}]
  },
  {
    query: 'pep',
    library: [
      {name:'Pepper',varieties:['Bell','Sweet']},
      {name:'Pepper Hot',varieties:['sweet','Habanero']}
    ]
  },
  {query:'',library:[{name:'Tomato',varieties:['Cherry']}]},
  {query:'zzz',library:[{name:'Tomato',varieties:['Cherry']}]}
];
for (const fixture of suggestionFixtures) {
  assert.deepEqual(
    optimizedSuggestions(fixture.query,fixture.library),
    legacySuggestions(fixture.query,fixture.library)
  );
}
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
