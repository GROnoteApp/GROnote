import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function getJournalUsageTotals(plant) {");
const end = app.indexOf("function formatJournalVolume(ml)", start);
assert.ok(start >= 0 && end > start, "Journal usage totals helper must exist.");
const helper = app.slice(start, end);

assert.ok(helper.includes("if (!plant) return { waterMl, nutrientTotals };") &&
  helper.includes("const plantCount = Math.max(1, Number(plant.quantity) || 1);") &&
  helper.includes("for (const log of (Array.isArray(plant.logs) ? plant.logs : []))"),
  "Usage totals must remain scoped to the selected plant and resolve its quantity once before log iteration.");
assert.ok(helper.includes("for (const line of content.split(/\\r?\\n/))") &&
  helper.includes("if (!productLine) continue;") &&
  helper.includes("if (!productName) continue;") &&
  helper.includes("if (!dosageMatch) continue;"),
  "Nutrient dosage lines must use direct iteration with callback-local skips converted to loop continues.");
assert.ok(helper.includes("perPlantMl * plantCount") && helper.includes("doseMl * plantCount"),
  "Water and per-plant nutrient amounts must still scale by the saved plant quantity.");
assert.ok(!helper.includes("journalPlants") && !helper.includes(".forEach("),
  "Usage totals must not allocate a one-item plant array or use nested callbacks.");

console.log("Journal usage totals process the selected plant, its logs and nutrient lines with direct loops while reusing plant quantity.");
