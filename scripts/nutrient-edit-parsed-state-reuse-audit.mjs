import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('function editJournalLog(');
const end = app.indexOf('async function deleteJournalLog(', start);
assert.ok(start >= 0 && end > start, 'Growth-log editor must exist.');
const edit = app.slice(start, end);

assert.ok(edit.includes('let hasRecordedNutrients = false;') &&
  edit.includes('hasRecordedNutrients = recordedBlocks.length > 0;'),
  'The editor must derive nutrient-section visibility from the already parsed brand blocks.');
assert.ok(edit.includes('const recordedBlocks = [];') &&
  edit.includes('recordedBlocks.push(activeBlock);'),
  'The recorded brand blocks must be the authoritative parsed source for visibility.');
assert.ok(!edit.includes('NUTRIENT_BRANDS_LIBRARY.some(') &&
  !edit.includes('new RegExp('),
  'The editor must not rescan every brand and construct a new regular expression after parsing the same text.');

console.log('Nutrient edit parsed-state reuse audit passed.');
