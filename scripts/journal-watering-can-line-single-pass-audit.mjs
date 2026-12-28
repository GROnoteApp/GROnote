import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function moveWateringCanLineBeforeNutrients(text)");
const end = app.indexOf("\n        function updateJournalEditLivePreview()", start);
assert.ok(start >= 0 && end > start, "Watering-can journal text helper must exist.");
const helper = app.slice(start, end);

assert.ok(helper.includes("const wateringCanLines = [];") &&
  helper.includes("const remaining = [];") &&
  helper.includes("let nutrientIndex = -1;") &&
  helper.includes("for (const line of lines)"),
  "The helper must partition watering-can and remaining lines in one direct pass.");
assert.ok(helper.includes("/^\\s*Watering Can:\\s*/i.test(line)") &&
  helper.includes("wateringCanLines.push(line)") &&
  helper.includes("continue;"),
  "All watering-can lines must be collected in their original order.");
assert.ok(helper.includes("nutrientIndex = remaining.length;") &&
  helper.includes("/^\\s*(?:Mixed with:|Fed with:)\\s*$/i.test(line)"),
  "The first nutrient header's index must be measured against the remaining lines.");
assert.ok(helper.includes("if (!wateringCanLines.length) return lines.join('\\n').trim();") &&
  helper.includes("remaining.splice(nutrientIndex < 0 ? 0 : nutrientIndex, 0, ...wateringCanLines)") &&
  helper.includes("return remaining.join('\\n').trim();"),
  "The helper must preserve the no-watering-line result and insert watering lines before the first nutrient header or at the beginning.");
assert.ok(!helper.includes("lines.filter(") && !helper.includes("remaining.filter(") &&
  !helper.includes("findIndex("),
  "Watering-can line normalization must not make multiple array passes.");

console.log("Journal watering-can line placement partitions text in one pass and preserves the nutrient-header insertion rule.");
