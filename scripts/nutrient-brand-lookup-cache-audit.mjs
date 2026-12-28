import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const libraryStart = app.indexOf('const NUTRIENT_BRANDS_LIBRARY = [');
const libraryEnd = app.indexOf('\n        ];', libraryStart);
const indexStart = app.indexOf('const NUTRIENT_BRAND_BY_NORMALIZED_NAME = new Map();', libraryEnd);
const dateFormatterStart = app.indexOf('const GRO_SHORT_DATE_FORMATTER', indexStart);
assert.ok(libraryStart >= 0 && libraryEnd > libraryStart && indexStart > libraryEnd &&
  dateFormatterStart > indexStart,
  'The normalized nutrient-brand index must be created once after the static catalogue.');

const indexSource = app.slice(indexStart, dateFormatterStart);
assert.ok(indexSource.includes('for (const brand of NUTRIENT_BRANDS_LIBRARY) {') &&
  indexSource.includes('NUTRIENT_BRAND_BY_NORMALIZED_NAME.set(brand.brand.toLowerCase(), brand);'),
  'The shared brand index must be populated directly from every catalogue entry.');

assert.ok(!app.includes('NUTRIENT_BRANDS_LIBRARY.find(') &&
  !app.includes('new Map(NUTRIENT_BRANDS_LIBRARY.map(') &&
  !app.includes('new Set(NUTRIENT_BRANDS_LIBRARY.map('),
  'Nutrient editing and selection must not rebuild catalogue indexes or linearly rescan brands.');

for (const [startMarker, endMarker, lookup] of [
  ['function handleNutrientBrandChange()', 'function restoreNutrientsForSelectedBrand(', 'NUTRIENT_BRAND_BY_NORMALIZED_NAME.get(String(brandName || \'\').toLowerCase())'],
  ['function restoreNutrientsForSelectedBrand(', 'function resizeJournalLogTextarea()', 'NUTRIENT_BRAND_BY_NORMALIZED_NAME.get('],
  ['function syncNutrientBrandToLog(', 'function applyNutrientSelection()', 'NUTRIENT_BRAND_BY_NORMALIZED_NAME.get('],
  ['function applyNutrientSelection()', 'async function unassignJournalPlantTag()', 'NUTRIENT_BRAND_BY_NORMALIZED_NAME.get('],
  ['function editJournalLog(', 'function deleteJournalLog(', 'NUTRIENT_BRAND_BY_NORMALIZED_NAME.get(']
]) {
  const start = app.indexOf(startMarker);
  const end = app.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, 'Missing nutrient lookup consumer: ' + startMarker);
  assert.ok(app.slice(start, end).includes(lookup),
    'Nutrient lookup consumer must use the shared normalized index: ' + startMarker);
}

console.log('Nutrient brand lookup cache audit passed (one shared index; no per-action catalogue maps, sets or linear brand searches).');
