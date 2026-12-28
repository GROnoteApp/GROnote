import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderPlants()");
const end = app.indexOf("// Delegate Growing Locations controls", start);
assert.ok(start >= 0 && end > start, "Plant collection rendering must be present.");
const render = app.slice(start, end);

assert.ok(render.includes("const compostYearByPlant = new Map();"),
  "Compost archive years must be cached by plant for the current render.");
assert.ok(render.includes("const compostYearSet = new Set();") &&
  render.includes("for (const year of compostYearByPlant.values()) compostYearSet.add(year);") &&
  render.includes("const compostYears = [...compostYearSet].sort("),
  "Compost year tabs must reuse cached archive years without an intermediate spread array.");
assert.ok(render.includes("const compostedYear = compostYearByPlant.get(p) || 'Unknown year';"),
  "The selected-year filter must reuse each plant's cached archive year.");
assert.ok(render.includes("const year = compostYearByPlant.get(plant) || 'Unknown year';"),
  "Compost sections must reuse each plant's cached archive year.");
assert.equal((render.match(/new Date\(String\(plant\.archivedAt\)\)/g) || []).length, 1,
  "Each archived plant date must be parsed once when building the render cache.");
assert.equal((render.match(/new Date\(String\(p\.archivedAt/g) || []).length, 0,
  "The year filter must not parse archived dates again.");
assert.equal((render.match(/new Date\(String\(plant\.archivedAt \|\|/g) || []).length, 0,
  "Compost grouping must not parse archived dates again.");

console.log("Compost archive years are calculated once per plant and reused by tabs, filtering and grouping.");
