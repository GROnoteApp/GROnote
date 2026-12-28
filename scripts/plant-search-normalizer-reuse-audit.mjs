import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const helperStart = app.indexOf('function normalizePlantSearchText(value) {');
const renderStart = app.indexOf('function renderPlants() {');
assert.ok(helperStart >= 0 && renderStart > helperStart, 'The normalizer must be declared once before the plant renderer.');
const helper = app.slice(helperStart, renderStart);
const rendererEnd = app.indexOf('// Delegate Growing Locations controls', renderStart);
assert.ok(rendererEnd > renderStart, 'Plant collection renderer boundary must exist.');
const renderer = app.slice(renderStart, rendererEnd);
assert.ok(helper.includes(".normalize('NFD')"), 'Canonical Unicode normalization must be retained.');
assert.ok(helper.includes('.toLocaleLowerCase()'), 'Locale-aware lowercasing must be retained.');
assert.ok(!renderer.includes('const normalizePlantSearchText ='), 'The renderer must not recreate the normalizer closure on every render.');
assert.ok(renderer.includes('normalizePlantSearchText(rawQuery)'), 'The query must use the shared helper.');
assert.ok(renderer.includes('normalizePlantSearchText('), 'Plant search documents must use the shared helper.');
console.log('Plant search normalizer reuse audit passed.');
