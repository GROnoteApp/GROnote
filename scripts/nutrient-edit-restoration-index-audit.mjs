import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('function editJournalLog(');
const end = app.indexOf('async function deleteJournalLog(', start);
assert.ok(start >= 0 && end > start, 'Growth-log nutrient edit restoration must exist.');
const edit = app.slice(start, end);
const firstBlockStart = edit.indexOf('if (firstBlock) {');
const firstBlockEnd = edit.indexOf('\n                    }\n                }', firstBlockStart);
assert.ok(firstBlockStart >= 0 && firstBlockEnd > firstBlockStart,
  'The first recorded nutrient block restoration section must exist.');
const restore = edit.slice(firstBlockStart, firstBlockEnd);

for (const requirement of [
  'const productIndexes = new Map();',
  'const productCheckboxes = new Map();',
  'for (let index = 0; index < firstBlock.brand.products.length; index++) {',
  'productIndexes.set(productKey, index)',
  'for (const checkbox of productList.querySelectorAll',
  'productCheckboxes.set(productKey, checkbox)',
  'for (const savedProduct of firstBlock.products) {',
  'const productIndex = productIndexes.get(productKey);',
  'const checkbox = productCheckboxes.get(productKey);',
  'if (productIndex === undefined) continue;',
  "unitSelect.value = unitValue === 'ml/l' ? 'ml/L' : unitValue"
]) {
  assert.ok(restore.includes(requirement), 'Missing indexed nutrient edit restoration requirement: ' + requirement);
}
assert.ok(!restore.includes('findIndex(') &&
  !restore.includes('Array.from(productList.querySelectorAll') &&
  !restore.includes('firstBlock.products.forEach('),
  'Restoration must not repeatedly scan product arrays or re-query the checkbox collection for each saved product.');

console.log('Nutrient edit restoration index audit passed (one product index and one checkbox index per edit).');
