import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf('function restoreNutrientsForSelectedBrand');
const end = app.indexOf('function resizeJournalLogTextarea', start);
assert.ok(start >= 0 && end > start, 'Nutrient restoration function must exist.');
const source = app.slice(start, end);
const indexPreparationStart = source.indexOf('const productCheckboxes = new Map();');
const savedLoopStart = source.indexOf('for (const saved of savedProducts)', indexPreparationStart);
assert.ok(indexPreparationStart >= 0 && savedLoopStart > indexPreparationStart,
  'Nutrient restoration must prepare checkbox indexes before applying saved products.');
const preparation = source.slice(indexPreparationStart, savedLoopStart);
const savedLoop = source.slice(savedLoopStart);

for (const requirement of [
  'for (const checkbox of productList.querySelectorAll',
  'const index = Number(checkbox.dataset.productIndex);',
  'const product = Number.isInteger(index) ? brandObj.products[index] : null;',
  'product.name.trim().toLowerCase() !== productKey',
  'productCheckboxes.set(productKey, checkbox)',
  "document.getElementById('dose-val-' + index)",
  "document.getElementById('dose-unit-' + index)",
  'checkbox.checked = false;'
]) {
  assert.ok(preparation.includes(requirement), 'Missing nutrient restoration checkbox-index requirement: ' + requirement);
}
for (const requirement of [
  'const checkbox = productCheckboxes.get(productKey);',
  'if (!checkbox) continue;',
  'const productIndex = Number(checkbox.dataset.productIndex);',
  'const product = Number.isInteger(productIndex) ? brandObj.products[productIndex] : null;',
  'product.name.trim().toLowerCase() !== productKey',
  'checkbox.checked = true;',
  'for (const saved of savedProducts)'
]) {
  assert.ok(savedLoop.includes(requirement), 'Missing saved nutrient checkbox-index reuse requirement: ' + requirement);
}
assert.ok(!source.includes('const productIndexes = new Map();'),
  'Restoration must not build a second catalogue-name index when checkbox indexes are already available.');
assert.ok(!source.includes('brandObj.products.findIndex('),
  'Restoration must not rescan the catalogue for saved products.');
assert.ok(!preparation.includes('for (let index = 0; index < brandObj.products.length; index++)'),
  'Restoration must reset controls from the rendered checkbox index rather than rescan the full catalogue.');
assert.ok(!source.includes('Array.from(productList.querySelectorAll'));
assert.ok(!source.includes('savedProducts.forEach('));
console.log('Nutrient restoration checkbox index reuse audit passed.');
