import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const cardStart = app.indexOf('const cardMarkup = (p, groupLocation');
const cardEnd = app.indexOf("// The Compost bin is grouped by each plant's sowing year", cardStart);
assert.ok(cardStart >= 0 && cardEnd > cardStart, 'Plant card renderer must exist.');
const card = app.slice(cardStart, cardEnd);

assert.ok(card.includes('const setupValues = Array.isArray(p.setup) ? p.setup : (p.setup ? [p.setup] : []);'),
  'Both array and legacy scalar setup values must remain supported.');
assert.ok(card.includes('const setupItems = [];') && card.includes('for (const value of setupValues) {'),
  'Setup labels must be prepared in a single pass.');
assert.ok(card.includes('const label = String(value).trim();') && card.includes('if (!label) continue;'),
  'Setup labels must retain string conversion, trimming and empty-value removal.');
assert.ok(card.includes("label === 'Heated propagator' && p.heatedPropagatorTemperatureC !== null && p.heatedPropagatorTemperatureC !== undefined && p.heatedPropagatorTemperatureC !== ''"),
  'Heated propagator temperature must still be included only when configured.');
assert.ok(card.includes("label + ' (' + p.heatedPropagatorTemperatureC + ' °C)'"),
  'Heated propagator temperature must retain the existing Celsius label.');
assert.ok(card.includes("const setupLabel = setupItems.length ? setupItems.join(', ') : 'Not specified';") &&
  card.includes('escapeHtml(setupLabel)'),
  'The joined setup label must preserve the fallback and HTML escaping.');
assert.ok(!card.includes('.map(value => String(value).trim())') &&
  !card.includes('.filter(Boolean)') &&
  !card.includes('.map(value => value === \'Heated propagator\''),
  'Setup rendering must not allocate multiple intermediate arrays.');

console.log('Plant card setup labels are prepared in a single pass.');
