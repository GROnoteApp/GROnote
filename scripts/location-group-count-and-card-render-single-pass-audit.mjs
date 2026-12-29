import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("let locationMarkup = '';");
const end = app.indexOf("if (insideOptionsNeedSave)", start);
assert.ok(start >= 0 && end > start, "Active Growing Location renderer must exist.");
const renderer = app.slice(start, end);

const countStart = renderer.indexOf("let plantCount = 0;");
const cardsLoopStart = renderer.indexOf("for (const plant of cards) {", countStart);
const cardMarkupIndex = renderer.indexOf("cardsMarkup += cardMarkup(plant, location, !activeGrid);", cardsLoopStart);
const countIncrementIndex = renderer.indexOf("plantCount += Math.max(0, Number(plant.quantity) || 0);", cardsLoopStart);
const cardsLoopEnd = renderer.indexOf("\n                }", cardsLoopStart);
assert.ok(countStart >= 0 && cardsLoopStart > countStart &&
  countIncrementIndex > cardsLoopStart && cardMarkupIndex > countIncrementIndex &&
  cardsLoopEnd > cardMarkupIndex,
  "Plant quantity counting and card markup must happen in the same location-group loop.");
assert.equal((renderer.match(/for \(const plant of cards\) \{/g) || []).length, 1,
  "Each location group must be traversed only once to count and render plant cards.");
assert.ok(renderer.includes("const activeGrid = getLocationPlantView(location) === 'grid';") &&
  renderer.includes("cardsMarkup += cardMarkup(plant, location, !activeGrid);"),
  "The existing location-specific grid/list choice must still control every card.");
assert.ok(renderer.includes("${plantCount} ${plantCount === 1 ? 'plant' : 'plants'}"),
  "The location heading must retain its exact plant quantity and singular/plural label.");

console.log("Growing Location plant counts and card markup share one pass per location group.");
