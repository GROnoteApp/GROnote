import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const renderStart = app.indexOf('function handleNutrientBrandChange');
const renderEnd = app.indexOf('function restoreNutrientsForSelectedBrand', renderStart);
assert.ok(renderStart >= 0 && renderEnd > renderStart, 'Nutrient brand renderer must exist.');
const renderSource = app.slice(renderStart, renderEnd);
assert.ok(renderSource.includes("checkbox.dataset.productIndex = String(index);"),
  'Each nutrient checkbox must retain its catalogue index.');

const syncStart = app.indexOf('function syncNutrientBrandToLog');
const syncEnd = app.indexOf('function applyNutrientSelection', syncStart);
assert.ok(syncStart >= 0 && syncEnd > syncStart, 'Nutrient brand sync function must exist.');
const syncSource = app.slice(syncStart, syncEnd);
const productSelectionSource = syncSource.slice(0, syncSource.indexOf('const lines ='));
for (const requirement of [
  `for (const checkbox of list.querySelectorAll('input[name="nutrient-product-check"]:checked'))`,
  'const index = Number(checkbox.dataset.productIndex);',
  'const product = Number.isInteger(index) ? brand.products[index] : null;',
  'product.name.trim().toLowerCase() !== checkbox.value.trim().toLowerCase()',
  "document.getElementById('dose-val-' + index)",
  "document.getElementById('dose-unit-' + index)",
  'products.push('
]) {
  assert.ok(syncSource.includes(requirement), 'Missing nutrient checkbox index reuse requirement: ' + requirement);
}
assert.ok(!productSelectionSource.includes('brand.products.findIndex('),
  'Nutrient brand sync must not rescan the product catalogue for each checked checkbox.');
assert.ok(!productSelectionSource.includes('.map(checkbox =>'),
  'Nutrient brand sync must iterate checked checkboxes directly.');
assert.ok(!productSelectionSource.includes('.filter(Boolean)'),
  'Nutrient product selection must not map and filter temporary arrays.');
console.log('Nutrient checkbox product index reuse audit passed.');
