import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const cardStart = app.indexOf('const cardMarkup = (p, groupLocation');
const cardEnd = app.indexOf("// The Compost bin is grouped by each plant's sowing year", cardStart);
assert.ok(cardStart >= 0 && cardEnd > cardStart, 'Plant card renderer must exist.');
const card = app.slice(cardStart, cardEnd);

assert.ok(card.includes('const setupIsArray = Array.isArray(p.setup);') &&
  card.includes('const setupCount = setupIsArray ? p.setup.length : (p.setup ? 1 : 0);'),
  'Both array and legacy scalar setup values must remain supported without wrapping scalars in arrays.');
assert.ok(card.includes('for (let setupIndex = 0; setupIndex < setupCount; setupIndex++) {') &&
  card.includes('const value = setupIsArray ? p.setup[setupIndex] : p.setup;'),
  'Setup labels must be prepared in a single indexed pass.');
assert.ok(card.includes('const label = String(value).trim();') && card.includes('if (!label) continue;'),
  'Setup labels must retain string conversion, trimming and empty-value removal.');
assert.ok(card.includes("if (hasSetupLabel) setupLabel += ', ';") &&
  card.includes('hasSetupLabel = true;'),
  'Setup labels must retain comma-separated ordering without an intermediate array.');
assert.ok(!card.includes('setupValues') && !card.includes('setupItems') &&
  !card.includes('[p.setup]'),
  'Setup rendering must not allocate temporary arrays.');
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
