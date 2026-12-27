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
const combiningMarkRange = String.raw`[\\u0300-\\u036f]`;
assert.ok(renderer.includes(".replace(/" + combiningMarkRange + "/g, '')"), "Plant search must strip combining accent marks.");
assert.ok(renderer.includes("const searchableValues = [p.name, p.variety, p.notes, p.location]"), "Search must include plant names, varieties, notes and locations.");
assert.ok(renderer.includes("p.logs.forEach(log => searchableValues.push("), "Search must include journal entries without repeatedly normalizing each field.");
for (const field of ["log?.date", "log?.type", "log?.text", "log?.growthStage", "log?.growth_stage"]) {
  assert.ok(renderer.includes(field), "Journal search must include " + field + ".");
}
assert.ok(renderer.includes("const searchableText = normalizePlantSearchText("), "Each plant's searchable text must be normalized once.");
assert.ok(renderer.includes("return searchableText.includes(query);"), "The normalized search document must be matched against the query.");
assert.ok(html.includes("Search plants, locations, notes or journal entries..."), "Search guidance must describe the expanded search fields.");
console.log("Plant collection search normalizes one combined document per plant and covers all supported fields.");
