import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderPlants()");
const groupStart = app.indexOf("const orderedLocations = [", start);
const groupEnd = app.indexOf("if (orderedLocations.some(location => locationTypes[location] === 'outdoor'))", groupStart);
assert.ok(start >= 0 && groupStart > start && groupEnd > groupStart, "Active location groups must be rendered.");
const groupRenderer = app.slice(groupStart, groupEnd);
assert.equal((groupRenderer.match(/const plantCount = cards\\.reduce/g) || []).length, 1,
  "Each location group must calculate its plant quantity once.");
assert.ok(groupRenderer.includes("${plantCount} ${plantCount === 1 ? 'plant' : 'plants'}"),
  "The location heading must reuse the calculated plant quantity and preserve singular/plural wording.");
assert.equal((groupRenderer.match(/cards\\.reduce\\(\\(total, plant\\)/g) || []).length, 1,
  "The location group must not repeat the plant quantity reduction.");
console.log("Plant quantities are calculated once and reused in each active location heading.");
