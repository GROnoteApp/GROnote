import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('function getJournalCumulativeRainfall(plant) {');
const end = app.indexOf('function renderJournalLogs(p)', start);
assert.ok(start >= 0 && end > start, 'Cumulative rainfall helper must exist.');
const helper = app.slice(start, end);

assert.ok(helper.includes('const weeklyTotals = new Map();'),
  'Rainfall windows must remain deduplicated by their start and end dates.');
assert.ok(helper.includes("weeklyTotals.set(match[1] + '|' + match[2]"),
  'Duplicate weekly windows must continue to be replaced by their unique date range.');
assert.ok(helper.includes('for (const week of weeklyTotals.values()) {'),
  'The deduplicated rainfall windows must be summarized in a single pass.');
assert.ok(helper.includes('totalMm += week.amount;'),
  'The one-pass summary must preserve cumulative rainfall totals.');
assert.ok(helper.includes('if (!earliestStart || week.start < earliestStart) earliestStart = week.start;'),
  'The one-pass summary must preserve the earliest covered date.');
assert.ok(helper.includes('if (addedAt && week.start <= addedAt && week.end >= addedAt) addedAtCovered = true;'),
  'The summary must still prefer the plant-added date when a weekly window covers it.');
assert.ok(helper.includes('since: addedAt && addedAtCovered ? addedAt : earliestStart'),
  'The displayed rainfall start date must retain the existing coverage rule.');
assert.ok(!helper.includes('Array.from(weeklyTotals.values())') &&
  !helper.includes('weeks.some(') && !helper.includes('weeks.reduce('),
  'The summary must not allocate and traverse a second array for repeated reductions.');

console.log('Cumulative rainfall summaries use one pass over deduplicated weeks.');
