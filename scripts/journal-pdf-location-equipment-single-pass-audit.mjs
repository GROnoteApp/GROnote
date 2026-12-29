import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('function downloadPlantJournalPDF(plantId)');
const end = app.indexOf('\\n        function', start + 1);
assert.ok(start >= 0 && end > start, 'Plant journal PDF generator must exist.');
const pdf = app.slice(start, end);

const selectionStart = pdf.indexOf('locationEquipmentSelections = [];');
const selectionEnd = pdf.indexOf('} catch (error)', selectionStart);
assert.ok(selectionStart >= 0 && selectionEnd > selectionStart,
  'PDF location equipment selections must be prepared in the guarded parsing block.');
const selection = pdf.slice(selectionStart, selectionEnd);

for (const requirement of [
  'locationEquipmentSelections = [];',
  'for (const key of selected) {',
  "if (typeof key !== 'string' || !key.includes('::')) continue;",
  "const parts = key.split('::');",
  'locationEquipmentSelections.push({',
  'category: parts[0],',
  "name: locationEquipmentNames[key] || parts.slice(1).join('::')"
]) {
  assert.ok(selection.includes(requirement), 'Missing single-pass PDF equipment selection requirement: ' + requirement);
}
assert.ok(!selection.includes('selected.filter(') && !selection.includes('selected.map('),
  'PDF equipment selection must not allocate filtered and mapped intermediate arrays.');
assert.ok(pdf.includes('for (const item of locationEquipmentSelections)'),
  'The selected equipment must continue into the existing category grouping pass.');

console.log('Plant journal PDF location equipment selections are built in one direct pass.');
