import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf("const storedPlantLocations = JSON.parse(getFloraAccountItem('flora_plant_locations') || 'null') || [];");
const end = app.indexOf("const DEFAULT_LOCATION_TYPES", start);
assert.ok(start >= 0 && end > start, 'Plant location startup normalization must exist before location type defaults.');
const initialization = app.slice(start, end);

for (const expected of [
  'let plantLocations = [];',
  'const seenPlantLocations = new Set();',
  'for (const location of storedPlantLocations) {',
  "const normalizedLocation = String(location || '').trim();",
  'if (!normalizedLocation || seenPlantLocations.has(normalizedLocation)) continue;',
  'seenPlantLocations.add(normalizedLocation);',
  'plantLocations.push(normalizedLocation);'
]) {
  assert.ok(initialization.includes(expected), 'Missing direct plant location normalization requirement: ' + expected);
}
assert.ok(!initialization.includes('.map(') && !initialization.includes('.filter(') && !initialization.includes('[...new Set('),
  'Plant location startup normalization must not allocate map/filter/spread intermediate arrays.');
console.log('Plant location startup normalization preserves trimmed, unique order in one direct pass.');
