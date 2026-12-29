import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const start = source.indexOf("const localPlants = readOwnedCache();");
const end = source.indexOf("const loadedPlants = [];", start);
assert.ok(start >= 0 && end > start, "Cloud plant merge indexes must be prepared before cloud rows are merged.");
const block = source.slice(start, end);

for (const expected of [
  "const localPlantsById = new Map();",
  "for (const plant of localPlants)",
  "localPlantsById.set(String(plant.id), plant);",
  "const deletedPlantIds = new Set();",
  "const pendingDeletedPlantIds = pending.userId === requestedUserId && Array.isArray(pending.deletedPlantIds)",
  "for (const plantId of pendingDeletedPlantIds)",
  "deletedPlantIds.add(String(plantId));"
]) {
  assert.ok(block.includes(expected), "Cloud plant index must preserve: " + expected);
}
assert.ok(!block.includes("localPlants.map(") && !block.includes("pending.deletedPlantIds : []).map(String)"),
  "Cloud plant indexes must not allocate temporary mapped arrays.");
console.log("Cloud plant index single-pass audit passed.");
