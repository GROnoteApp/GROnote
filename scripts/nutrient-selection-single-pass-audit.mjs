import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const start = source.indexOf("function applyNutrientSelection() {");
const end = source.indexOf("const logTextarea = document.getElementById('log-text');", start);
assert.ok(start >= 0 && end > start, "Nutrient selection handler must exist.");
const block = source.slice(start, end);

for (const requirement of [
  "const checkedBoxes = document.querySelectorAll('input[name=\"nutrient-product-check\"]:checked');",
  "if (!checkedBoxes.length) return;",
  "const selectedProducts = [];",
  "for (const cb of checkedBoxes)",
  "if (!selectedBrand) continue;",
  "if (!product) continue;",
  "selectedProducts.push({ brand: selectedBrand, product, amount:",
  "if (!selectedProducts.length) return;"
]) {
  assert.ok(block.includes(requirement), "Nutrient selection must preserve single-pass requirement: " + requirement);
}
assert.ok(!block.includes("Array.from(document.querySelectorAll('input[name=\"nutrient-product-check\"]:checked'))"),
  "Nutrient selection must iterate the checkbox NodeList directly.");
assert.ok(!block.includes("checkedBoxes.map(") && !block.includes(".filter(Boolean)"),
  "Nutrient selection must not allocate intermediate mapped and filtered arrays.");
console.log("Nutrient selection single-pass audit passed.");
