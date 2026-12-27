import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("container.innerHTML = orderedLocations.map((location, locationIndex) => {");
const end = app.indexOf("}).join('');", start);
assert.ok(start >= 0 && end > start, "The active location-group renderer must be present.");

const renderer = app.slice(start, end);
const declarations = [
  "const showLocationDetails = locationDetailsVisibility[location] === true;",
  "const locationDetailText = locationDetails[location];",
  "const showOutdoorWeather = locationHeaderWeatherVisible && isOutdoor && showLocationDetails;"
];
for (const declaration of declarations) {
  assert.ok(renderer.includes(declaration), "Location display state must be resolved once: " + declaration);
}

const templateStart = renderer.indexOf("return `");
assert.ok(templateStart >= 0, "The location group HTML template must be present.");
const template = renderer.slice(templateStart);
assert.ok(!template.includes("locationDetailsVisibility[location]"), "The template must reuse the precomputed visibility flag.");
assert.ok(!template.includes("locationDetails[location]"), "The template must reuse the precomputed location details.");
assert.ok(!template.includes("locationTypes[location]"), "The template must reuse the precomputed outdoor flag.");
assert.ok(template.includes("showOutdoorWeather"), "Outdoor weather visibility must use the precomputed condition.");
assert.ok(template.includes("showLocationDetails"), "Location detail controls must use the precomputed visibility flag.");
assert.ok(template.includes("locationDetailText"), "Location detail content must use the precomputed text.");

console.log("Plant location display state reuse audit passed.");
