import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderPlants()");
const groupStart = app.indexOf("const orderedLocations = [];", start);
const groupEnd = app.indexOf("// Delegate Growing Locations controls", groupStart);
assert.ok(start >= 0 && groupStart > start && groupEnd > groupStart, "Active location groups must be rendered.");
const groupRenderer = app.slice(groupStart, groupEnd);
assert.ok(groupRenderer.includes("let plantCount = 0;") &&
  groupRenderer.includes("for (const plant of cards) {") &&
  groupRenderer.includes("plantCount += Math.max(0, Number(plant.quantity) || 0);"),
  "Each location group must count plant quantities in one direct pass.");
assert.ok(!groupRenderer.includes("cards.reduce("), "Plant counts must not allocate a reduction callback.");
assert.ok(groupRenderer.includes("${plantCount} ${plantCount === 1 ? 'plant' : 'plants'}"),
  "The location heading must reuse the calculated plant quantity and preserve singular/plural wording.");
assert.ok(groupRenderer.includes("if (hasOutdoorLocation) loadOutdoorWeather();"),
  "Outdoor weather must be loaded from the cached group-presence flag.");
console.log("Plant quantities are counted directly once per location group and reused in each heading.");
