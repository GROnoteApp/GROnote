import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const renderStart = app.indexOf("function renderPlants()");
const filterStart = app.indexOf("const filtered = [];", renderStart);
const filterEnd = app.indexOf("if (filtered.length === 0)", filterStart);
assert.ok(renderStart >= 0 && filterStart > renderStart && filterEnd > filterStart,
  "Plant filtering and reminder preparation boundaries must exist.");
const filtering = app.slice(filterStart, filterEnd);

assert.ok(filtering.includes("for (const p of plants) {") && !filtering.includes("plants.forEach("),
  "Plant filtering must iterate directly without allocating a callback.");
assert.ok(filtering.includes("filtered.push(p);"),
  "Every plant passing the existing filters must remain in the filtered collection.");
assert.ok(filtering.includes("if ((archiveView === 'archived') !== Boolean(p.archivedAt)) continue;") &&
  filtering.includes("if (archiveView === 'active' && selectedLocation && (p.location || '') !== selectedLocation) continue;"),
  "Active and Compost view and location filtering must retain their existing conditions.");
assert.ok(filtering.includes("if (!searchableText.includes(query)) continue;"),
  "Search mismatches must skip only the current plant.");
assert.ok(filtering.includes("const reminderLog = getEarliestFeedReminderLog(p);") &&
  filtering.includes("feedReminderByPlantId.set(String(p.id),"),
  "Due reminder markup must still be prepared for each visible plant.");
assert.ok(filtering.includes("if (!reminderLog) continue;") &&
  filtering.includes("if (Number.isNaN(reminderDate.getTime())) continue;") &&
  filtering.includes("if (reminderDay.getTime() > feedReminderToday.getTime()) continue;"),
  "Plants without a valid due or overdue reminder must remain visible without a reminder bell.");
assert.ok(!filtering.includes("return;"),
  "The direct loop must not retain callback-style early returns that would exit the whole renderer.");

console.log("Plant filtering and due-reminder preparation use direct iteration with unchanged per-plant skip behaviour.");
