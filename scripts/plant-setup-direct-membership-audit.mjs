import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const start = source.indexOf("// Also record the medium chosen during plant creation as a separate journal entry.");
assert.notEqual(start, -1, "Plant creation must retain its initial medium journal entry.");

const end = source.indexOf("// Save only names and varieties explicitly entered by the user.", start);
assert.notEqual(end, -1, "Plant creation setup preparation must remain within the expected block.");

const block = source.slice(start, end);
assert.match(
  block,
  /const setupInput = Array\.isArray\(plantData\.setup\)[\s\S]*?const initialSetupValues = \[\];[\s\S]*?for \(const value of setupInput\)/,
  "Setup options must be normalized in one direct pass into a reusable array."
);
assert.match(
  block,
  /const initialSetup = initialSetupValues\.join\(', '\);/,
  "The display string must be built from the normalized setup array."
);
assert.match(
  block,
  /if \(normalizedValue === 'Heated propagator'\) hasHeatedPropagator = true;[\s\S]*?const initialHeatedTemperature = hasHeatedPropagator/,
  "Heated propagator detection must occur during normalization and control temperature retention."
);
assert.doesNotMatch(
  block,
  /initialSetup\.split\(', '\)\.map\(value => value\.trim\(\)\)\.includes\('Heated propagator'\)/,
  "Do not split and remap the display string to detect the heated propagator."
);

console.log("Plant setup direct-membership audit passed.");
