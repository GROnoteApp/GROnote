import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function getPersonalPlantLibrary() {");
const end = app.indexOf("function savePersonalPlantLibrary(library)", start);
assert.ok(start >= 0 && end > start, "Personal plant library migration helper must exist.");
const helper = app.slice(start, end);
assert.ok(helper.includes("for (const plant of (Array.isArray(plants) ? plants : [])) {") &&
  helper.includes("varietyKeys: new Set()") &&
  helper.includes("entry.varietyKeys.has(varietyKey)") &&
  helper.includes("entry.varietyKeys.add(varietyKey)"),
  "Migration must use direct iteration and a per-plant-name set for case-insensitive variety deduplication.");
assert.ok(helper.includes("const initial = [...library.values()].map(({ name, varieties }) => ({ name, varieties }));"),
  "Temporary lookup sets must not be written into the persisted library schema.");
assert.ok(!helper.includes(".forEach(") && !helper.includes(".varieties.some("),
  "Migration must not use callback iteration or repeatedly scan existing varieties.");

const optimized = vm.runInNewContext(
  helper + "\ngetPersonalPlantLibrary",
  {
    plants: [],
    getFloraAccountItem: () => null,
    setFloraAccountItem: () => {}
  }
);
function runOptimized(plants) {
  let stored = null;
  let saved = null;
  const fn = vm.runInNewContext(helper + "\ngetPersonalPlantLibrary", {
    plants,
    getFloraAccountItem: () => stored,
    setFloraAccountItem: (_key, value) => { stored = value; saved = value; }
  });
  const result = fn();
  return {result: JSON.parse(JSON.stringify(result)), saved: JSON.parse(saved)};
}
function legacy(plants) {
  const library = new Map();
  (Array.isArray(plants) ? plants : []).forEach(plant => {
    const name = String(plant.name || "").trim();
    if (!name) return;
    const key = name.toLocaleLowerCase();
    if (!library.has(key)) library.set(key, {name,varieties:[]});
    const variety = String(plant.variety || "").trim();
    if (variety && !library.get(key).varieties.some(v => v.toLocaleLowerCase() === variety.toLocaleLowerCase())) {
      library.get(key).varieties.push(variety);
    }
  });
  return [...library.values()];
}
const fixtures=[
  [
    {name:"Tomato",variety:"Cherry"},
    {name:"tomato",variety:"Beefsteak"},
    {name:"TOMATO",variety:"cherry"},
    {name:" Cucumber ",variety:"Quick Snack"},
    {name:"cucumber",variety:"Quick Snack "},
    {name:"",variety:"Ignored"},
    {name:"   ",variety:"Ignored"},
    {name:"Tomato",variety:""}
  ],
  [
    {name:"Peppers",variety:"A"},
    {name:"Peppers",variety:"a"},
    {name:"Peppers",variety:"B"},
    {name:"Peppers",variety:"B"}
  ],
  [],
  null
];
for(const fixture of fixtures) {
  const actual=runOptimized(fixture);
  assert.deepEqual(actual.result,legacy(fixture));
  assert.deepEqual(actual.saved,legacy(fixture));
}
console.log("Personal plant library migration uses indexed variety deduplication and preserves the persisted data shape.");
