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
assert.equal(filter.split('normalizePlantSearchText(').length - 1, 1, "Each candidate plant must be normalized once, not once per field or journal entry.");
assert.ok(filter.includes("searchableValues.filter(value => value !== null && value !== undefined).join(' ')"), "Search must safely combine available values.");
assert.ok(filter.includes("for (const log of p.logs) {") && !filter.includes("p.logs.forEach("), "Journal fields must be collected without a per-entry callback.");
assert.ok(filter.includes("if (!searchableText.includes(query)) return;"), "The combined searchable text must match the normalized query before a plant is added.");
assert.ok(filter.includes("if ((archiveView === 'archived') !== Boolean(p.archivedAt)) return;"), "Active and composted plants must remain separated.");
assert.ok(filter.includes("if (archiveView === 'active' && selectedLocation && (p.location || '') !== selectedLocation) return;"), "Location filtering must remain in place.");
console.log("Plant collection search normalizes once per plant while preserving archive and location filters.");
