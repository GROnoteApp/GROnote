import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('function getLatestJournalMediumSetup(plant) {');
const end = app.indexOf('function updateJournalMediumSetupHeader(plant) {', start);
assert.ok(start >= 0 && end > start, 'Journal medium/setup helper must exist.');
const helper = app.slice(start, end);
assert.ok(helper.includes('for (let index = 0; index < logs.length; index++)'),
  'Journal medium/setup history must be inspected in one pass.');
assert.ok(helper.includes("if (String(log.type || '').toLowerCase() !== 'medium') continue;"),
  'Only medium-change entries may supply the journal header.');
assert.ok(helper.includes('timestamp > latestTimestamp || (timestamp === latestTimestamp && index > latestIndex)'),
  'Newest dates must win, with later source entries breaking equal-date ties.');
assert.ok(helper.includes('if (!medium && !setup) continue;'),
  'Entries without a recoverable medium or setup must be skipped.');
assert.ok(helper.includes('log.heatedPropagatorTemperatureC ?? (temperatureMatch ? Number(temperatureMatch[1]) : null)'),
  'Stored heated-propagator temperatures must retain precedence over parsed text.');
assert.ok(helper.includes('Heated propagator (' + "' + temperature + ' °C)"),
  'Heated propagator temperature must remain visible in the derived setup.');
assert.ok(!/\.map\s*\(|\.filter\s*\(|\.sort\s*\(/.test(helper),
  'The helper must not allocate intermediate map/filter/sort arrays.');
assert.ok(helper.includes('return latest || {'),
  'Plants without a usable medium log must retain their current plant-level fallback.');
console.log('Journal medium/setup history is resolved in one pass without intermediate arrays.');
