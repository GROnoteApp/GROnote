import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const brandStart = app.indexOf('function populateNutrientBrandOptions()');
const brandEnd = app.indexOf('function handleNutrientBrandChange()', brandStart);
const productEnd = app.indexOf('function restoreNutrientsForSelectedBrand', brandEnd);
assert.ok(brandStart >= 0 && brandEnd > brandStart && productEnd > brandEnd,
  'Nutrient brand and product renderers must exist.');
const brandSource = app.slice(brandStart, brandEnd);
const productSource = app.slice(brandEnd, productEnd);

assert.ok(!/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(brandSource));
assert.ok(!/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(productSource));
for (const requirement of [
  "brandSelect.replaceChildren(...brandOptions)",
  "option.textContent = brand.brand",
  "brandOptions[0].textContent = '-- Choose Brand --'"
]) assert.ok(brandSource.includes(requirement), 'Missing nutrient brand DOM requirement: ' + requirement);
for (const requirement of [
  "productList.replaceChildren(...productRows)",
  "productName.textContent = product.name",
  "dosage.textContent = 'Rec: ' + product.dosage",
  "checkbox.value = product.name",
  "amount.id = 'dose-val-' + index",
  "unit.id = 'dose-unit-' + index",
  "restoreNutrientsForSelectedBrand(brandObj)"
]) assert.ok(productSource.includes(requirement), 'Missing nutrient product DOM requirement: ' + requirement);
console.log('Nutrient catalogue DOM rendering audit passed.');
