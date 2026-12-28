import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderPlants()");
const cardStart = app.indexOf("const cardMarkup =", start);
const cardEnd = app.indexOf("// The Compost bin is grouped", cardStart);
const groupStart = app.indexOf("const orderedLocations = [", cardEnd);
const groupEnd = app.indexOf("if (orderedLocations.some(location => locationTypes[location] === 'outdoor'))", groupStart);

assert.ok(start >= 0 && cardStart > start && cardEnd > cardStart && groupStart > cardEnd && groupEnd > groupStart,
  "Plant card and active location group renderers must be present.");

const cardRenderer = app.slice(cardStart, cardEnd);
const groupRenderer = app.slice(groupStart, groupEnd);

assert.ok(cardRenderer.includes("listViewOverride = null"),
  "Plant cards must accept a precomputed list-view override.");
assert.ok(cardRenderer.includes("listViewOverride === null ? getLocationPlantView(plantLocation) === 'list' : listViewOverride"),
  "Plant cards must only read the saved view when no override is supplied.");
assert.equal((cardRenderer.match(/getLocationPlantView\(plantLocation\)/g) || []).length, 1,
  "The fallback saved-view lookup must occur only once in the card renderer.");
assert.ok(groupRenderer.includes("const activeGrid = getLocationPlantView(location) === 'grid'"),
  "Each location group must resolve its saved view once.");
assert.ok(groupRenderer.includes("for (const plant of cards) {") &&
  groupRenderer.includes("cardsMarkup += cardMarkup(plant, location, !activeGrid);"),
  "Every card in an active location group must reuse the group's precomputed view in direct iteration.");
assert.ok(cardRenderer.includes("listViewOverride === null ?") && cardRenderer.includes(": listViewOverride"),
  "The precomputed view must control the existing list-only card styling.");

console.log("Plant cards reuse their location group's saved grid/list view without repeated account-setting lookups.");
