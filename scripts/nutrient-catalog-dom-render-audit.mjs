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
  "document.createDocumentFragment()",
  "placeholder.textContent = '-- Choose Brand --'",
  "for (const brand of NUTRIENT_BRANDS_LIBRARY) {",
  "option.textContent = brand.brand",
  "brandOptions.append(option)",
  "brandSelect.replaceChildren(brandOptions)"
]) assert.ok(brandSource.includes(requirement), 'Missing nutrient brand DOM requirement: ' + requirement);
for (const requirement of [
  "const productRows = document.createDocumentFragment()",
  "for (let index = 0; index < brandObj.products.length; index++)",
  "const product = brandObj.products[index]",
  "productRows.append(row)",
  "productList.replaceChildren(productRows)",
  "productName.textContent = product.name",
  "dosage.textContent = 'Rec: ' + product.dosage",
  "checkbox.value = product.name",
  "amount.id = 'dose-val-' + index",
  "unit.id = 'dose-unit-' + index",
  "for (const value of ['ml', 'ml/L', 'tsp'])",
  "restoreNutrientsForSelectedBrand(brandObj)"
]) assert.ok(productSource.includes(requirement), 'Missing nutrient product DOM requirement: ' + requirement);
assert.ok(!brandSource.includes('NUTRIENT_BRANDS_LIBRARY.map('));
assert.ok(!productSource.includes('brandObj.products.map(') && !productSource.includes("['ml', 'ml/L', 'tsp'].forEach("));
console.log('Nutrient catalogue DOM rendering audit passed.');
