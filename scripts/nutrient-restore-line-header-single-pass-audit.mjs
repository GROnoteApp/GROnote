import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function restoreNutrientsForSelectedBrand(brandObj)");
const end = app.indexOf("// Index the rendered controls", start);
assert.ok(start >= 0 && end > start, "Nutrient restore helper must exist.");
const block = app.slice(start, end);
for (const expected of [
  "const lines = [];",
  "let feedHeaderIndex = -1;",
  "for (const rawLine of normalizedText.split(/\\r?\\n/)) {",
  "const line = rawLine.trim();",
  "if (!line) continue;",
  "if (feedHeaderIndex < 0 && /^(?:Mixed with:|Fed with:)$/i.test(line))",
  "feedHeaderIndex = lines.length;",
  "lines.push(line);",
  "if (feedHeaderIndex < 0) return;"
]) {
  assert.ok(block.includes(expected), "Nutrient restore must preserve: " + expected);
}
assert.ok(!block.includes(".map(line => line.trim())") &&
  !block.includes(".filter(Boolean)") && !block.includes("lines.findIndex("),
  "Nutrient restore must normalize lines and locate the first header in one pass.");

function normalizeAndFindHeader(source) {
  const lines = [];
  let headerIndex = -1;
  for (const rawLine of String(source || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (headerIndex < 0 && /^(?:Mixed with:|Fed with:)$/i.test(line)) headerIndex = lines.length;
    lines.push(line);
  }
  return { lines, headerIndex };
}
const fixtures = [
  { source:"  notes  \n\n Mixed with: \n\n Brand A: \n • Product (5 ml) ", lines:["notes","Mixed with:","Brand A:","• Product (5 ml)"], headerIndex:1 },
  { source:"Fed with:\n Brand A:\n• Product (1 ml)\nFed with:", lines:["Fed with:","Brand A:","• Product (1 ml)","Fed with:"], headerIndex:0 },
  { source:"Notes only\nBrand A:", lines:["Notes only","Brand A:"], headerIndex:-1 },
  { source:"  \n  ", lines:[], headerIndex:-1 }
];
for (const fixture of fixtures) assert.deepEqual(normalizeAndFindHeader(fixture.source), { lines:fixture.lines, headerIndex:fixture.headerIndex });
console.log("Nutrient restoration trims non-empty lines and finds its first header in one pass.");
