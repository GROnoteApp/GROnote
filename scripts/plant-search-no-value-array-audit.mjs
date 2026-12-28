import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderPlants()");
const end = app.indexOf("const cardMarkup =", start);
assert.ok(start >= 0 && end > start, "Plant collection renderer must exist.");
const renderer = app.slice(start, end);
const filterStart = renderer.indexOf("const filtered = [];");
const filterEnd = renderer.indexOf("if (filtered.length === 0)", filterStart);
assert.ok(filterStart >= 0 && filterEnd > filterStart, "Plant collection filter pass must exist.");
const filter = renderer.slice(filterStart, filterEnd);

assert.ok(!filter.includes("const searchableValues = ["), "Plant search must not allocate a combined value array.");
assert.ok(!filter.includes("searchableValues.push("), "Journal values must not be pushed into a temporary array.");
assert.ok(!filter.includes("const logValues = ["), "Journal entries must not allocate a temporary values array.");
assert.ok(filter.includes("let searchableDocument = '';") && filter.includes("let hasSearchableValue = false;"), "Search document assembly must retain explicit separator state.");

const fields = [
  "p.name", "p.variety", "p.notes", "p.location",
  "log?.date", "log?.type", "log?.text", "log?.growthStage", "log?.growth_stage"
];
for (const field of fields) {
  assert.ok(filter.includes(field + " !== null && " + field + " !== undefined"), "Search must omit null and undefined values for " + field + ".");
  const stringField = field.startsWith("log?.") ? "log." + field.slice(5) : field;
  assert.ok(filter.includes("String(" + stringField + ")"), "Search must preserve string conversion for " + field + ".");
}
assert.ok(filter.includes("if (hasSearchableValue) searchableDocument += ' ';"), "Search terms must retain a single separating space.");
assert.ok(filter.includes("normalizePlantSearchText(searchableDocument)"), "The assembled document must be normalized once.");
assert.ok(filter.includes("if (!searchableText.includes(query)) continue;"), "Search matching must remain unchanged.");
assert.ok(filter.includes("for (const log of p.logs) {"), "Journal content must remain searchable without callback iteration.");
console.log("Plant search builds its document without temporary value arrays and preserves searchable fields and separators.");
