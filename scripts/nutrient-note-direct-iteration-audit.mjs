import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const section = (startMarker, endMarker) => {
  const start = app.indexOf(startMarker);
  const end = app.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, 'Missing nutrient parser section: ' + startMarker);
  return app.slice(start, end);
};

const restore = section('function restoreNutrientsForSelectedBrand(', 'function resizeJournalLogTextarea()');
assert.ok(restore.includes('for (let index = feedHeaderIndex + 1; index < lines.length; index++) {') &&
  restore.includes('const line = lines[index];') && restore.includes('continue;') &&
  !restore.includes('lines.slice(feedHeaderIndex + 1).forEach('),
  'Saved nutrient restoration must iterate existing lines directly without a sliced callback array.');

const sync = section('function syncNutrientBrandToLog(', 'function applyNutrientSelection()');
assert.ok(sync.includes('for (const line of lines) {') &&
  sync.includes('if (/^(?:Mixed with:|Fed with:)$/i.test(line)) continue;') &&
  !sync.includes('lines.forEach('),
  'Nutrient block synchronization must use direct iteration and preserve skipped header lines.');

const apply = section('function applyNutrientSelection()', 'async function unassignJournalPlantTag()');
const parserStart = apply.indexOf('const currentText = logTextarea.value');
const parserEnd = apply.indexOf('// Merge selected products into this brand.', parserStart);
assert.ok(parserStart >= 0 && parserEnd > parserStart, 'Nutrient selection parser boundary must exist.');
const parser = apply.slice(parserStart, parserEnd);
assert.ok(parser.includes('for (const rawLine of currentText.split(/\\r?\\n/)) {') &&
  parser.includes('const line = rawLine.trim();') &&
  parser.includes('const matchedBrand = brandHeader') &&
  !parser.includes('.map(line => line.trim())') &&
  !parser.includes('.filter(Boolean)') && !parser.includes('lines.forEach('),
  'Applying nutrient selections must normalize and parse raw lines directly and resolve each brand once.');

const edit = section('function editJournalLog(', 'async function deleteJournalLog(');
assert.ok(edit.includes('for (let index = feedHeaderIndex + 1; index < feedLines.length; index++) {') &&
  edit.includes('const line = feedLines[index];') && edit.includes('continue;') &&
  !edit.includes('feedLines.slice(feedHeaderIndex + 1).forEach('),
  'Growth-log editing must parse recorded nutrient blocks without allocating a sliced array.');

console.log('Nutrient note direct-iteration audit passed (four parsers; no sliced line arrays or forEach callbacks).');
