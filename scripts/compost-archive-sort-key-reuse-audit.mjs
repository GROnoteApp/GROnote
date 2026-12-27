import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const cacheStart = app.indexOf("const compostYearByPlant = new Map();");
const filterStart = app.indexOf("const journalTip = document.getElementById('plants-journal-tip');", cacheStart);
assert.ok(cacheStart >= 0 && filterStart > cacheStart, "Compost preparation cache boundaries must be present.");
const preparation = app.slice(cacheStart, filterStart);
assert.ok(preparation.includes("const compostArchivedAtSortKeyByPlant = new Map();"), "Compost archive sort keys must have a render-scoped cache.");
assert.ok(preparation.includes("compostArchivedAtSortKeyByPlant.set(plant, String(plant.archivedAt || ''));"), "Each composted plant's archive date must be converted once during preparation.");

const compostStart = app.indexOf("// The Compost bin is grouped by each plant's sowing year.");
const compostEnd = app.indexOf("// Keep active plants grouped by growing location.", compostStart);
assert.ok(compostStart >= 0 && compostEnd > compostStart, "Compost grouping boundaries must be present.");
const compost = app.slice(compostStart, compostEnd);
assert.ok(compost.includes("compostArchivedAtSortKeyByPlant.get(b)"), "Compost sorting must reuse the cached later-plant key.");
assert.ok(compost.includes("compostArchivedAtSortKeyByPlant.get(a)"), "Compost sorting must reuse the cached earlier-plant key.");
assert.ok(!/String\(b\.archivedAt\s*\|\|\s*''\)/.test(compost), "The sort comparator must not repeatedly convert archivedAt values.");
assert.ok(!/String\(a\.archivedAt\s*\|\|\s*''\)/.test(compost), "The sort comparator must not repeatedly convert archivedAt values.");

console.log("Compost archive sort-key reuse audit passed.");
