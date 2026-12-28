import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('function renderPlantLocationControls(');
const end = app.indexOf('async function fetchPlantLocationsFromCloudOrLocal()', start);
assert.ok(start >= 0 && end > start, 'Plant location controls renderer must exist.');
const renderer = app.slice(start, end);
const startIndex = renderer.indexOf('const availableLocations = [];');
const endIndex = renderer.indexOf('if (filterSelect)', startIndex);
assert.ok(startIndex >= 0 && endIndex > startIndex, 'Available locations must be prepared before both selectors.');
const aggregation = renderer.slice(startIndex, endIndex);
for (const expected of [
  'const seenAvailableLocations = new Set();',
  'const addAvailableLocation = value => {',
  'const location = String(value || \'\').trim();',
  'if (!location || seenAvailableLocations.has(location)) return;',
  'seenAvailableLocations.add(location);',
  'availableLocations.push(location);',
  'for (const location of (Array.isArray(plantLocations) ? plantLocations : [])) {',
  'for (const plant of plants) {',
  'addAvailableLocation(plant.location);'
]) assert.ok(aggregation.includes(expected), 'Location aggregation must preserve: ' + expected);
assert.ok(!aggregation.includes('plantLocations.map(') && !aggregation.includes('plants.map(') && !aggregation.includes('.filter(') && !aggregation.includes('...new Set(['),
  'Available locations must not be assembled through intermediate spread, map or filter arrays.');
assert.ok(renderer.indexOf('const availableLocations = [];') < renderer.indexOf('for (const location of availableLocations) {'),
  'The same prepared list must feed both location selectors through direct iteration.');
assert.ok(renderer.includes('for (const location of plantLocations) {'),
  'The plant selector must append options without a mapped array.');
console.log('Plant location options are normalized and deduplicated without intermediate arrays.');
