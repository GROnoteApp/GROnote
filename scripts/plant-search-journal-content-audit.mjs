import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const html = readFileSync("index.html", "utf8");
const helperStart = app.indexOf("function normalizePlantSearchText(value) {");
const start = app.indexOf("function renderPlants() {");
const end = app.indexOf("const cardMarkup =", start);
assert.ok(helperStart >= 0 && start > helperStart && end > start, "Shared normalizer and plant collection renderer must exist.");
const helper = app.slice(helperStart, start);
const renderer = app.slice(start, end);

assert.ok(renderer.includes("normalizePlantSearchText"), "Plant search must normalize text.");
assert.ok(helper.includes(".normalize('NFD')"), "Plant search must normalize accented characters.");
const combiningMarkRange = String.raw`[\u0300-\u036f]`;
assert.ok(helper.includes(".replace(/" + combiningMarkRange + "/g, '')"), "Plant search must strip combining accent marks.");
for (const field of ["p.name", "p.variety", "p.notes", "p.location"]) {
  assert.ok(renderer.includes(field + " !== null && " + field + " !== undefined"), "Search must include " + field + " without a temporary value array.");
}
assert.ok(renderer.includes("for (const log of p.logs) {"), "Search must include journal entries through direct iteration without a per-entry callback.");
assert.ok(!renderer.includes("searchableValues") && !renderer.includes("logValues"), "Search must not allocate temporary arrays for searchable values.");
for (const field of ["log?.date", "log?.type", "log?.text", "log?.growthStage", "log?.growth_stage"]) {
  assert.ok(renderer.includes(field), "Journal search must include " + field + ".");
}
assert.ok(renderer.includes("const searchableText = normalizePlantSearchText("), "Each plant's searchable text must be normalized once.");
assert.ok(renderer.includes("if (!searchableText.includes(query)) continue;"), "The normalized search document must be matched against the query before adding a plant to the visible list.");
assert.ok(html.includes("Search plants, locations, notes or journal entries..."), "Search guidance must describe the expanded search fields.");
console.log("Plant collection search normalizes one combined document per plant and covers all supported fields.");
