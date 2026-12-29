import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('// Also record the medium chosen during plant creation as a separate journal entry.');
const end = app.indexOf('initialMediumLog = {', start);
assert.ok(start >= 0 && end > start, 'Initial medium journal setup block must exist.');
const source = app.slice(start, end);

assert.ok(source.includes("const setupInput = Array.isArray(plantData.setup) ? plantData.setup : (plantData.setup ? [plantData.setup] : []);"),
  'Array and single-value setup input must both remain supported.');
assert.ok(source.includes('const initialSetupValues = [];') &&
  source.includes('for (const value of setupInput) {'),
  'Setup values must be normalized in one direct pass.');
assert.ok(source.includes('const normalizedValue = String(value).trim();') &&
  source.includes('if (!normalizedValue) continue;'),
  'Values must be stringified, trimmed and empty entries excluded.');
assert.ok(source.includes('initialSetupValues.push(normalizedValue);'),
  'Normalized setup labels must retain their original order.');
assert.ok(source.includes("if (normalizedValue === 'Heated propagator') hasHeatedPropagator = true;"),
  'Heated propagator detection must happen during the normalization pass.');
assert.ok(source.includes("const initialSetup = initialSetupValues.join(', ');"),
  'The journal setup summary must preserve comma-separated formatting.');
assert.ok(source.includes('const initialHeatedTemperature = hasHeatedPropagator') &&
  source.includes('? plantData.heatedPropagatorTemperatureC'),
  'Heated propagator temperature must only be retained when that setup is selected.');
assert.ok(!/\.map\s*\(|\.filter\s*\(|\.includes\s*\(/.test(source),
  'Initial setup preparation must not repeat collection passes or allocate intermediate arrays.');
console.log('Initial medium journal setup values are normalized and classified in one pass.');
