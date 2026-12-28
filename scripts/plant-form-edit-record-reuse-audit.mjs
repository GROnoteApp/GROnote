import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('async function handlePlantSubmit(e) {');
const end = app.indexOf('let initialMediumLog = null;', start);
assert.ok(start >= 0 && end > start, 'Plant submit handler must exist.');
const handler = app.slice(start, end);
assert.ok(handler.includes("const existingPlant = editId ? plants.find(p => String(p.id) === String(editId)) : null;"),
  'The edited plant record must be resolved once using the existing string-safe ID comparison.');
assert.ok(handler.includes('nfcTagLinked: editId ? !!existingPlant?.nfcTagLinked : !!pendingNfcId,'),
  'The existing NFC link state must be reused when editing.');
assert.ok(handler.includes("customIconPath: editId ? (existingPlant?.customIconPath || '') : '',") &&
  handler.includes("customIconUrl: editId ? (existingPlant?.customIconUrl || '') : '',"),
  'The existing custom plant photo path and URL must be reused when editing.');
assert.equal((handler.match(/plants\.find\(p => String\(p\.id\) === String\(editId\)\)/g) || []).length, 1,
  'The edit form must not repeat the same plant lookup for each saved field.');
console.log('Plant edit form reuses its existing plant record for tag and photo fields.');
