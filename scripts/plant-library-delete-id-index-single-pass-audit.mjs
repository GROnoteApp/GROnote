import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const start = source.indexOf("async function deleteMyPlantLibraryEntry(index) {");
const end = source.indexOf("\n        async function ", start + 1);
assert.ok(start >= 0 && end > start, "Personal plant library deletion handler must exist.");
const block = source.slice(start, end);

for (const expected of [
  "const deletedIds = [];",
  "const deletedIdSet = new Set();",
  "for (const plant of matchingPlants)",
  "deletedIds.push(plant.id);",
  "deletedIdSet.add(String(plant.id));",
  "plants = plants.filter(plant => !deletedIdSet.has(String(plant.id)));",
  "deletedIds.forEach(id => markFloraSyncPending('plant-delete', id));",
  "await Promise.all(deletedIds.map(id => deletePlantFromCloud(id)))",
  "deletedIdSet.has(String(openJournalPlantId))"
]) {
  assert.ok(block.includes(expected), "Plant library deletion must preserve: " + expected);
}
assert.ok(!block.includes("matchingPlants.map(plant => plant.id)"),
  "Deletion must not allocate a mapped ID array.");
assert.ok(!block.includes("deletedIds.map(String)"),
  "Deletion must not allocate a second normalized ID array.");
console.log("Plant library deletion ID-index single-pass audit passed.");
