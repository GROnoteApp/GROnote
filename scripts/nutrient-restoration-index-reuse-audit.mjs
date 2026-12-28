import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf('function restoreNutrientsForSelectedBrand');
const end = app.indexOf('function resizeJournalLogTextarea', start);
assert.ok(start >= 0 && end > start, 'Nutrient restoration function must exist.');
const source = app.slice(start, end);

for (const requirement of [
  'const productCheckboxes = new Map();',
  'const productIndexes = new Map();',
  'productCheckboxes.set(productKey, checkbox)',
  'productIndexes.set(productKey, index)',
  'productCheckboxes.get(productKey)',
  'productIndexes.get(productKey)',
  'for (const saved of savedProducts)',
  `for (const checkbox of productList.querySelectorAll('input[name="nutrient-product-check"]'))`,
  "for (let index = 0; index < brandObj.products.length; index++)",
  "if (productIndex === undefined) continue;",
  "unit.value = unitValue === 'ml/l' ? 'ml/L' : unitValue"
]) {
  assert.ok(source.includes(requirement), 'Missing nutrient restoration index-reuse requirement: ' + requirement);
}
assert.ok(!source.includes('Array.from(productList.querySelectorAll'));
assert.ok(!source.includes('brandObj.products.findIndex('));
assert.ok(!source.includes('brandObj.products.forEach('));
assert.ok(!source.includes('savedProducts.forEach('));
console.log('Nutrient restoration index reuse audit passed.');
