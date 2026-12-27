import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const renderStart = app.indexOf("function renderPlants()");
const renderEnd = app.indexOf("function createPlantPhotoFallbackElement()", renderStart);
assert.ok(renderStart >= 0 && renderEnd > renderStart, "Plant collection renderer must exist.");
const renderer = app.slice(renderStart, renderEnd);

const cardStart = renderer.indexOf("const cardMarkup =");
const cardEnd = renderer.indexOf("// The Compost bin is grouped", cardStart);
assert.ok(cardStart >= 0 && cardEnd > cardStart, "Plant card renderer must exist.");
const cardRenderer = renderer.slice(cardStart, cardEnd);

assert.ok(!cardRenderer.includes("sharedLocationDetails"),
  "Plant cards must not calculate location details that are not rendered.");
assert.ok(!cardRenderer.includes("savedLocationDetails"),
  "Plant cards must not depend on a redundant saved-location-details snapshot.");
assert.ok(!renderer.includes("flora_plant_location_details"),
  "The collection render must not read saved location details solely for the unused card calculation.");
assert.ok(cardRenderer.includes("const plantLocation ="),
  "Plant location grouping must remain available for card content.");
assert.ok(cardRenderer.includes("const setupItems ="),
  "Plant setup details must continue rendering.");
console.log("Plant card rendering avoids an unused per-card location-details lookup and redundant storage read.");
