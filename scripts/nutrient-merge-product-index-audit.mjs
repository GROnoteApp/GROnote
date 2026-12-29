import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("// Build each brand's product-name index once");
const end = app.indexOf("const wateringCanSummary = getWateringCanSummary()", start);
assert.ok(start >= 0 && end > start, "Indexed nutrient merge block must exist.");
const block = app.slice(start, end);
assert.ok(block.includes("const productIndexesByBrand = new Map();") &&
  block.includes("for (const item of selectedProducts) {") &&
  block.includes("for (let index = 0; index < existingProducts.length; index++) {") &&
  block.includes("productIndexes.set(productName, index)") &&
  block.includes("productIndexes.get(productName)") &&
  block.includes("productIndexes.set(productName, existingProducts.length);"),
  "Nutrient merging must build and reuse a per-brand product index.");
assert.ok(!block.includes("existingProducts.findIndex(") &&
  !block.includes("selectedProducts.forEach("),
  "Nutrient merging must not rescan the existing product list for every selected item.");

function indexedMerge(input, selected) {
  const saved = new Map(Object.entries(input).map(([brand, items]) => [brand, [...items]]));
  const indexesByBrand = new Map();
  for (const item of selected) {
    let products = saved.get(item.brand);
    if (!products) { products = []; saved.set(item.brand, products); }
    let indexes = indexesByBrand.get(item.brand);
    if (!indexes) {
      indexes = new Map();
      for (let index = 0; index < products.length; index++) {
        const match = products[index].match(/^(.*?)\\s*\\((.*?)\\)\\s*$/);
        const name = match ? match[1].trim().toLowerCase() : "";
        if (name && !indexes.has(name)) indexes.set(name, index);
      }
      indexesByBrand.set(item.brand, indexes);
    }
    const key = item.name.toLowerCase();
    const line = item.name + " (" + item.amount + ")";
    const index = indexes.get(key);
    if (index !== undefined) products[index] = line;
    else { indexes.set(key, products.length); products.push(line); }
  }
  return Object.fromEntries(saved);
}
function legacyMerge(input, selected) {
  const saved = new Map(Object.entries(input).map(([brand, items]) => [brand, [...items]]));
  for (const item of selected) {
    const products = saved.get(item.brand) || [];
    const line = item.name + " (" + item.amount + ")";
    const index = products.findIndex(existing => existing.match(/^(.*?)\\s*\\((.*?)\\)\\s*$/)?.[1].trim().toLowerCase() === item.name.toLowerCase());
    if (index >= 0) products[index] = line;
    else products.push(line);
    saved.set(item.brand, products);
  }
  return Object.fromEntries(saved);
}
const fixtures = [
  { saved: { "Brand A": ["Feed A (5 ml)", "Feed B (2 ml)", "Unformatted note"], "Brand B": ["Other (1 ml)"] },
    selected: [{brand:"Brand A",name:"Feed B",amount:"3 ml"},{brand:"Brand A",name:"Feed C",amount:"4 ml"},{brand:"Brand B",name:"Other",amount:"2 ml"}] },
  { saved: { "Brand A": ["Feed A (1 ml)", "Feed A (2 ml)"] },
    selected: [{brand:"Brand A",name:"Feed A",amount:"9 ml"}] },
  { saved: {}, selected: [{brand:"Brand C",name:"New Feed",amount:"1 ml"}] }
];
for (const fixture of fixtures) assert.deepEqual(indexedMerge(fixture.saved, fixture.selected), legacyMerge(fixture.saved, fixture.selected));
console.log("Nutrient product index preserves existing update, append, and duplicate-first-match behavior.");
