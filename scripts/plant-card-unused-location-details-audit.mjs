import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const renderStart = app.indexOf("function renderPlants()");
const cardStart = app.indexOf("const cardMarkup =", renderStart);
const cardEnd = app.indexOf("// The Compost bin is grouped", cardStart);
assert.ok(renderStart >= 0 && cardStart > renderStart && cardEnd > cardStart,
  "Plant collection and card renderers must exist.");
const renderer = app.slice(renderStart, cardEnd);
const cardRenderer = app.slice(cardStart, cardEnd);

assert.ok(!cardRenderer.includes("sharedLocationDetails"),
  "Plant cards must not calculate location details that are not rendered.");
assert.ok(!cardRenderer.includes("savedLocationDetails"),
  "Plant cards must not depend on a redundant saved-location-details snapshot.");
assert.ok(!renderer.includes("flora_plant_location_details"),
  "The collection render must not read saved location details solely for the unused card calculation.");
assert.ok(cardRenderer.includes("const plantLocation ="),
  "Plant location grouping must remain available for card content.");
assert.ok(cardRenderer.includes("let setupLabel =") && cardRenderer.includes("escapeHtml(setupLabel)"),
  "Plant setup details must continue rendering.");
console.log("Plant card rendering avoids an unused per-card location-details lookup and redundant storage read.");
