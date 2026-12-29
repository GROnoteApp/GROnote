import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("supabase/functions/weekly-outdoor-weather/index.ts", "utf8");
const plantLoad = source.indexOf("if (plantsExceededLimit) continue;");
const indexStart = source.indexOf("const plantsByLocation = new Map<string, any[]>();", plantLoad);
const locationLoop = source.indexOf("for (const location of names) {", indexStart);
const locationValidation = source.indexOf("if (!isValidOutdoorLocationName(location, types, coords)) continue;", locationLoop);
const lookup = source.indexOf("const matchingPlants = plantsByLocation.get(location);", locationValidation);
const recordStart = source.indexOf("const records: any[] = [];", lookup);
const recordLoop = source.indexOf("for (const plant of matchingPlants) {", recordStart);
const upsert = source.indexOf('.upsert(records, { onConflict: "id" })', recordLoop);

assert.ok(plantLoad >= 0 && indexStart > plantLoad && locationLoop > indexStart &&
  locationValidation > locationLoop && lookup > locationValidation && recordStart > lookup && recordLoop > recordStart && upsert > recordLoop,
  "Each user's plants must be indexed before location processing and journal records must be built directly.");
const indexBlock = source.slice(indexStart, locationLoop);
assert.ok(indexBlock.includes("for (const plant of userPlants) {") &&
  indexBlock.includes('const plantLocation = (plant.location || "").trim();') &&
  indexBlock.includes("plantsByLocation.get(plantLocation)") &&
  indexBlock.includes("plantsByLocation.set(plantLocation, locationPlants)") &&
  indexBlock.includes("locationPlants.push(plant);"),
  "The location index must preserve trimmed location keys and original plant order.");
assert.ok(source.slice(locationLoop, lookup).includes("isValidOutdoorLocationName(location, types, coords)"),
  "The original location list must be revalidated before its indexed plant lookup.");
assert.ok(!source.slice(locationLoop, recordStart).includes("userPlants.filter("),
  "Outdoor locations must not rescan the complete user plant list.");
const recordsBlock = source.slice(recordStart, upsert);
assert.ok(recordsBlock.includes("records.push({") &&
  recordsBlock.includes('"weather-week-" + weekKey + "-" + slug(location) + "-" + plant.id') &&
  recordsBlock.includes("plant_id: plant.id, user_id: row.user_id") &&
  recordsBlock.includes('type: "Weekly Weather Summary"') &&
  recordsBlock.includes("text: summary, photos: []"),
  "Direct record collection must preserve deterministic IDs and owner-scoped journal fields.");
assert.ok(!recordsBlock.includes("matchingPlants.map("),
  "Weekly journal records must be collected without an intermediate mapped array.");

const samplePlants = [
  { id: "a", location: "Greenhouse" },
  { id: "b", location: " Patio " },
  { id: "c", location: "Greenhouse" },
  { id: "d", location: "" }
];
const sampleIndex = new Map();
for (const plant of samplePlants) {
  const key = (plant.location || "").trim();
  let group = sampleIndex.get(key);
  if (!group) {
    group = [];
    sampleIndex.set(key, group);
  }
  group.push(plant);
}
assert.deepEqual(sampleIndex.get("Greenhouse").map(plant => plant.id), ["a", "c"]);
assert.deepEqual(sampleIndex.get("Patio").map(plant => plant.id), ["b"]);
assert.deepEqual(sampleIndex.get(""), ["d"].map(id => samplePlants.find(plant => plant.id === id)));

console.log("Weekly outdoor weather plants are indexed once per account and journal rows are collected directly.");
