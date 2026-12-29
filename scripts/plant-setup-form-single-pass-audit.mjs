import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const start = source.indexOf("const selectedSetupInputs = document.querySelectorAll('#plant-setup-options input[name=\"plant-setup-option\"]:checked');");
const end = source.indexOf("const setupOther =", start);
assert.ok(start >= 0 && end > start, "Plant form setup normalization must remain in the plant data preparation block.");
const block = source.slice(start, end);

for (const expected of [
  "const setup = [];",
  "let hasHeatedPropagator = false;",
  "for (const input of selectedSetupInputs)",
  "const value = input.value;",
  "if (value === 'Heated propagator') hasHeatedPropagator = true;",
  "if (value !== 'Other') setup.push(value);",
  "setup,",
  "heatedPropagatorTemperatureC: hasHeatedPropagator &&"
]) {
  assert.ok(block.includes(expected), "Missing single-pass plant setup form requirement: " + expected);
}
assert.equal((block.match(/querySelectorAll\('#plant-setup-options input\[name=\"plant-setup-option\"\]:checked'\)/g) || []).length, 0,
  "The plant data block must not repeat the setup checkbox query after collecting the NodeList.");
assert.ok(!block.includes("Array.from(selectedSetupInputs)") && !block.includes("selectedSetupInputs).some("),
  "Setup options and heated-propagator state must be derived in the same direct iteration.");
console.log("Plant setup form single-pass audit passed.");
