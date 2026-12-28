import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function getJournalCumulativeRainfall(plant) {");
const end = app.indexOf("function getGrowthLogSortDate(rawDate)", start);
assert.ok(start >= 0 && end > start, "Cumulative rainfall helper must exist.");
const helper = app.slice(start, end);

assert.ok(helper.includes("for (const log of (Array.isArray(plant.logs) ? plant.logs : []))") &&
  helper.includes("if (!JOURNAL_RAINFALL_LOG_TYPES.has(log.type)) continue;"),
  "Rainfall logs must use direct iteration and skip non-rainfall entries without exiting the helper.");
assert.ok(helper.includes("weeklyTotals.set(match[1] + '|' + match[2]") &&
  helper.includes("for (const week of weeklyTotals.values()) {"),
  "Rainfall windows must remain deduplicated and summarized in one pass.");
assert.ok(helper.includes("totalMm += week.amount;") &&
  helper.includes("since: addedAt && addedAtCovered ? addedAt : earliestStart"),
  "Cumulative totals and the plant-added-date coverage rule must remain unchanged.");
assert.ok(!helper.includes(".forEach("),
  "Rainfall log processing must not use callback iteration.");

console.log("Cumulative rainfall log processing uses direct iteration and preserves the existing deduplicated one-pass summary.");
