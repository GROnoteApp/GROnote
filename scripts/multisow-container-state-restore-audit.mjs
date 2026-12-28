import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function getMultisowContainerStates(plant) {");
const end = app.indexOf("function renderMultisowContainerRows(plant)", start);
assert.ok(start >= 0 && end > start, "Multi-sow container state helper must exist.");
const helper = app.slice(start, end);
assert.ok(helper.includes("const re = /Multi-sow container (\\d+) \\| germinated: (\\d+) \\| thinned: (\\d+)/g;"),
  "The journal snapshot expression must be compiled once per helper call.");
assert.ok(helper.includes("for (const log of (Array.isArray(plant.logs) ? plant.logs : [])) {") &&
  helper.includes("re.lastIndex = 0;"),
  "Logs must use direct iteration and reset the reusable global expression for each log.");
assert.ok(!helper.includes(".forEach(") && helper.indexOf("const re =") < helper.indexOf("for (const log"),
  "The reusable expression must be declared outside the log loop.");
assert.ok(helper.includes("if (state && !restored.has(index))") &&
  helper.includes("restored.add(index);"),
  "Only the newest valid snapshot for each container may be restored.");

const optimized = vm.runInNewContext(helper + "\ngetMultisowContainerStates");
function legacy(plant) {
  const count = Math.max(0, Math.floor(Number(plant.multisowPots) || 0));
  const rawLabel = String(plant.multisowContainerType || "pot").replace(/s$/i, "");
  const label = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
  const states = Array.from({length: count}, (_, i) => ({index: i + 1, germinated: 0, thinned: 0}));
  const restored = new Set();
  (Array.isArray(plant.logs) ? plant.logs : []).forEach(log => {
    const re = /Multi-sow container (\d+) \| germinated: (\d+) \| thinned: (\d+)/g;
    let match;
    while ((match = re.exec(String(log.text || "")))) {
      const index = Number(match[1]);
      const state = states[index - 1];
      if (state && !restored.has(index)) {
        state.germinated = Number(match[2]);
        state.thinned = Number(match[3]);
        restored.add(index);
      }
    }
  });
  return {label, states};
}
const fixtures = [
  {multisowPots:3,multisowContainerType:"pots",logs:[
    {text:"Multi-sow container 1 | germinated: 4 | thinned: 1\nMulti-sow container 2 | germinated: 3 | thinned: 0"},
    {text:"Multi-sow container 1 | germinated: 2 | thinned: 0\nMulti-sow container 3 | germinated: 5 | thinned: 2"}
  ]},
  {multisowPots:2,multisowContainerType:"tray",logs:[
    {text:"unrelated entry"},
    {text:"Multi-sow container 2 | germinated: 7 | thinned: 3"},
    {text:"Multi-sow container 2 | germinated: 1 | thinned: 0"}
  ]},
  {multisowPots:0,logs:[{text:"Multi-sow container 1 | germinated: 1 | thinned: 0"}]},
  {multisowPots:4,logs:[]},
  {multisowPots:2,logs:null}
];
for (const fixture of fixtures) {
  assert.deepEqual(JSON.parse(JSON.stringify(optimized(fixture))), legacy(fixture),
    "Restored multi-sow states must remain identical for fixture " + JSON.stringify(fixture));
}
console.log("Multi-sow restoration reuses one regular expression and preserves newest-first container snapshots.");
