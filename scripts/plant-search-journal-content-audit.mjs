import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const html = readFileSync("index.html", "utf8");
const start = app.indexOf("function renderPlants()");
const end = app.indexOf("const cardMarkup =", start);
assert.ok(start >= 0 && end > start, "Plant collection renderer must exist.");
const renderer = app.slice(start, end);

assert.ok(renderer.includes("normalizePlantSearchText"), "Plant search must normalize text.");
assert.ok(renderer.includes(".normalize('NFD')"), "Plant search must normalize accented characters.");
const combiningMarkRange = String.raw`[\u0300-\u036f]`;
assert.ok(renderer.includes(".replace(/" + combiningMarkRange + "/g, '')"), "Plant search must strip combining accent marks.");
assert.ok(renderer.includes("matchesPlantSearch(p.name)"), "Plant names must remain searchable.");
assert.ok(renderer.includes("matchesPlantSearch(p.variety)"), "Plant varieties must remain searchable.");
assert.ok(renderer.includes("matchesPlantSearch(p.notes)"), "Plant notes must remain searchable.");
assert.ok(renderer.includes("matchesPlantSearch(p.location)"), "Growing locations must be searchable.");
assert.ok(renderer.includes("Array.isArray(p.logs)"), "Journal search must safely handle missing log arrays.");
for (const field of ["log?.date", "log?.type", "log?.text", "log?.growthStage", "log?.growth_stage"]) {
  assert.ok(renderer.includes(field), "Journal search must include " + field + ".");
}
assert.ok(html.includes("Search plants, locations, notes or journal entries..."), "Search guidance must describe the expanded search fields.");
console.log("Plant collection search covers names, varieties, locations, notes and journal entries.");
