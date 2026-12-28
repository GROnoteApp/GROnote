import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("// Keep active plants grouped by growing location.");
const end = app.indexOf("// Use a Set for configured-location membership", start);
assert.ok(start >= 0 && end > start, "Active growing-location grouping boundaries must exist.");
const grouping = app.slice(start, end);

assert.ok(grouping.includes("const groups = new Map();"), "Active location groups must remain Map-backed.");
assert.ok(grouping.includes("for (const plant of filtered) {") && !grouping.includes("filtered.forEach("),
  "Filtered plants must be grouped through direct iteration without a callback.");
assert.ok(grouping.includes("const location = (plant.location || '').trim() || 'No location assigned';"),
  "Plant locations must retain trimming and the unassigned-location fallback.");
assert.ok(grouping.includes("if (!groups.has(location)) groups.set(location, []);") &&
  grouping.includes("groups.get(location).push(plant);"),
  "Plants must retain their original order within each location group.");
console.log("Active plants are grouped by location with direct iteration and unchanged grouping semantics.");
