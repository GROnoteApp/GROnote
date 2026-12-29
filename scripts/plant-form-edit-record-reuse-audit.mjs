import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('async function handlePlantSubmit(e) {');
const end = app.indexOf('let initialMediumLog = null;', start);
assert.ok(start >= 0 && end > start, 'Plant submit handler must exist.');
const handler = app.slice(start, end);
assert.ok(handler.includes("const existingPlantIndex = editId ? plants.findIndex(p => String(p.id) === String(editId)) : -1;") &&
  handler.includes('const existingPlant = existingPlantIndex >= 0 ? plants[existingPlantIndex] : null;'),
  'The edited plant record and its array position must be resolved together using the string-safe ID comparison.');
assert.ok(handler.includes('const idx = existingPlantIndex;') &&
  !/plants\\.find\\(p => String\\(p\\.id\\) === String\\(editId\\)\\)/.test(handler) &&
  !handler.includes('plants.findIndex(p => p.id === editId'),
  'Saving the edited plant must reuse its initial index rather than scan the plant collection again.');
assert.ok(handler.includes('nfcTagLinked: editId ? !!existingPlant?.nfcTagLinked : !!pendingNfcId,'),
  'The existing NFC link state must be reused when editing.');
assert.ok(handler.includes("customIconPath: editId ? (existingPlant?.customIconPath || '') : '',") &&
  handler.includes("customIconUrl: editId ? (existingPlant?.customIconUrl || '') : '',"),
  'The existing custom plant photo path and URL must be reused when editing.');
assert.equal((handler.match(/plants\.find\(p => String\(p\.id\) === String\(editId\)\)/g) || []).length, 1,
  'The edit form must not repeat the same plant lookup for each saved field.');
console.log('Plant edit form reuses its existing plant record for tag and photo fields.');
