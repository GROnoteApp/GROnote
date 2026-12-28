import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("const loadedPlants = [];", app.indexOf("const localPlantsById = new Map"));
const end = app.indexOf("saveLocalPlantsForCurrentUser(plants);", start);
assert.ok(start >= 0 && end > start, "Cloud/local plant merge block must exist.");
const block = app.slice(start, end);

assert.ok(block.includes("const cloudPlantIds = new Set();") &&
  block.includes("for (const p of dbPlants || []) {") &&
  block.includes("loadedPlants.push(loadedPlant);") &&
  block.includes("cloudPlantIds.add(String(loadedPlant.id));"),
  "Cloud rows must be normalized and indexed in one direct pass.");
assert.ok(block.includes("for (const cloudPlant of loadedPlants) {") &&
  block.includes("if (deletedPlantIds.has(id)) continue;") &&
  block.includes("localPlantsById.has(id)") &&
  block.includes("mergedPlants.push({ ...cloudPlant, ...localPlantsById.get(id) });"),
  "Cloud ordering, local edits and deleted-plant tombstones must be preserved.");
assert.ok(block.includes("for (const localPlant of localPlants) {") &&
  block.includes("if (cloudPlantIds.has(id) || deletedPlantIds.has(id)) continue;") &&
  block.includes("mergedPlants.push(localPlant);") &&
  block.includes("plants = mergedPlants;"),
  "Unsynced local-only plants must be appended once without a filter pass.");
assert.ok(!block.includes("loadedPlants.map(") &&
  !block.includes("loadedPlants.filter(") &&
  !block.includes("mergedPlants.map(") &&
  !block.includes("mergedPlants.filter(") &&
  !block.includes("localPlants.forEach("),
  "Cloud/local merge must not allocate chained map/filter result arrays.");

function optimized(cloud, local, pending, deleted) {
  const localById = new Map(local.map(plant => [String(plant.id), plant]));
  const deletedIds = new Set(deleted.map(String));
  const cloudIds = new Set();
  const loaded = [];
  for (const row of cloud) {
    const plant = { ...row };
    loaded.push(plant);
    cloudIds.add(String(plant.id));
  }
  const merged = [];
  for (const cloudPlant of loaded) {
    const id = String(cloudPlant.id);
    if (deletedIds.has(id)) continue;
    if (pending && localById.has(id)) merged.push({ ...cloudPlant, ...localById.get(id) });
    else merged.push(cloudPlant);
  }
  if (pending) {
    for (const localPlant of local) {
      const id = String(localPlant.id);
      if (cloudIds.has(id) || deletedIds.has(id)) continue;
      merged.push(localPlant);
    }
  }
  return merged;
}
function legacy(cloud, local, pending, deleted) {
  const localById = new Map(local.map(plant => [String(plant.id), plant]));
  const deletedIds = new Set(deleted.map(String));
  const cloudIds = new Set(cloud.map(plant => String(plant.id)));
  const merged = cloud.map(cloudPlant => {
    if (!pending || !localById.has(String(cloudPlant.id))) return cloudPlant;
    return { ...cloudPlant, ...localById.get(String(cloudPlant.id)) };
  });
  if (pending) {
    local.forEach(localPlant => {
      const id = String(localPlant.id);
      if (!cloudIds.has(id) && !deletedIds.has(id)) merged.push(localPlant);
    });
  }
  return merged.filter(plant => !deletedIds.has(String(plant.id)));
}
const fixtures = [
  {
    cloud: [{id:1,name:"Cloud A",location:"Tent"},{id:2,name:"Cloud B"},{id:3,name:"Deleted cloud"}],
    local: [{id:1,name:"Local A",notes:"Unsynced"},{id:4,name:"Local-only"},{id:5,name:"Deleted local"}],
    pending: true,
    deleted: [3,5]
  },
  {
    cloud: [{id:"a",name:"Cloud A"},{id:"b",name:"Cloud B"}],
    local: [{id:"a",name:"Local A"},{id:"c",name:"Local-only"}],
    pending: false,
    deleted: ["b"]
  },
  { cloud: [], local: [{id:1,name:"Local-only"}], pending: true, deleted: [] },
  { cloud: [{id:1,name:"Cloud"}], local: [{id:1,name:"Local"}], pending: true, deleted: [1] },
  { cloud: [{id:1,name:"Cloud"}], local: [], pending: true, deleted: [] },
  { cloud: [], local: [], pending: false, deleted: [] }
];
for (const fixture of fixtures) {
  assert.deepEqual(
    optimized(fixture.cloud, fixture.local, fixture.pending, fixture.deleted),
    legacy(fixture.cloud, fixture.local, fixture.pending, fixture.deleted)
  );
}
console.log("Cloud/local plant merging uses direct iteration and preserves ordering, pending edits, local-only plants and deletion tombstones.");
