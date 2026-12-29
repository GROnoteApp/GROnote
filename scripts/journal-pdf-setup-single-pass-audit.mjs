import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const start = source.indexOf("function downloadPlantJournalPDF(plantId) {");
const end = source.indexOf("const heatedTemperature = Number(plant.heatedPropagatorTemperatureC);", start);
assert.ok(start >= 0 && end > start, "PDF export setup preparation must remain inside the journal PDF function.");
const setupBlock = source.slice(start, end);

for (const expected of [
  "const setup = [];",
  "const rawSetup = Array.isArray(plant.setup) ? plant.setup : (plant.setup ? [plant.setup] : []);",
  "let heatedPropagatorIndex = -1;",
  "for (const value of rawSetup)",
  "if (!value) continue;",
  "const option = String(value);",
  "if (option === 'Heated propagator') heatedPropagatorIndex = setup.length;",
  "setup.push(option);"
]) {
  assert.ok(setupBlock.includes(expected), "Missing single-pass PDF setup requirement: " + expected);
}
assert.ok(!setupBlock.includes(".filter(Boolean).map(String)"),
  "PDF setup preparation must not allocate separate filtered and mapped arrays.");
const temperatureBlock = source.slice(end, source.indexOf("const type = plant.quantityType || 'plants';", end));
assert.ok(temperatureBlock.includes("heatedPropagatorIndex !== -1"),
  "Heated propagator temperature must use the index captured during normalization.");
assert.ok(!temperatureBlock.includes("setup.indexOf("),
  "Heated propagator lookup must not rescan the normalized setup array.");
console.log("Journal PDF setup single-pass audit passed.");
