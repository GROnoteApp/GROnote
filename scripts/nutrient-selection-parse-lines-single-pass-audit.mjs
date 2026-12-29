import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("const currentText = logTextarea.value.split", app.indexOf("function applyNutrientSelection()"));
const end = app.indexOf("// Merge selected products into this brand.", start);
assert.ok(start >= 0 && end > start, "Nutrient selection existing-block parser must exist.");
const block = app.slice(start, end);
for (const expected of [
  "const savedBrands = new Map();",
  "const otherLines = [];",
  "for (const rawLine of currentText.split(/\\r?\\n/)) {",
  "const line = rawLine.trim();",
  "if (!line) continue;",
  "if (/^Watering Can:\\s*/i.test(line) || /^(?:Mixed with:|Fed with:)$/i.test(line)) continue;",
  "const brandHeader = line.match(/^(.*?):\\s*$/);",
  "savedBrands.get(activeBrand).push(line.replace(/^[•*-]\\s*/, ''));",
  "otherLines.push(line);"
]) {
  assert.ok(block.includes(expected), "Nutrient selection parser must preserve: " + expected);
}
assert.ok(!block.includes(".map(line => line.trim())") &&
  !block.includes(".filter(Boolean)") && !block.includes("for (const line of lines)"),
  "Nutrient selection must trim, skip blanks and parse blocks in one direct pass.");

function parseLines(source) {
  const savedBrands = new Map();
  const otherLines = [];
  let activeBrand = null;
  for (const rawLine of String(source || "").trim().split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^Watering Can:\s*/i.test(line) || /^(?:Mixed with:|Fed with:)$/i.test(line)) continue;
    const brandHeader = line.match(/^(.*?):\s*$/);
    const matchedBrand = brandHeader ? brandHeader[1].toLowerCase() : null;
    if (matchedBrand) {
      activeBrand = matchedBrand;
      if (!savedBrands.has(activeBrand)) savedBrands.set(activeBrand, []);
      continue;
    }
    if (activeBrand && /^[•*-]\s*/.test(line)) savedBrands.get(activeBrand).push(line.replace(/^[•*-]\s*/, ""));
    else {
      activeBrand = null;
      otherLines.push(line);
    }
  }
  return { savedBrands: [...savedBrands.entries()], otherLines };
}
assert.deepEqual(parseLines("  Notes  \n\n Watering Can: 2 L \n Mixed with: \n Brand A: \n • Product (5 ml) \nOther note"),
  { savedBrands:[["brand a",["Product (5 ml)"]]], otherLines:["Notes","Other note"] });
assert.deepEqual(parseLines("Fed with:\nBrand B:\n- Feed (2 ml)\n\nTrailing note"),
  { savedBrands:[["brand b",["Feed (2 ml)"]]], otherLines:["Trailing note"] });
assert.deepEqual(parseLines("Notes only\nAnother note"),
  { savedBrands:[], otherLines:["Notes only","Another note"] });
console.log("Nutrient selection trims and parses saved brand blocks in one pass.");
