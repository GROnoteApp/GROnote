import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('function getJournalUsageTotals(plant) {');
const end = app.indexOf('function formatJournalVolume(ml)', start);
assert.ok(start >= 0 && end > start, 'Combined journal summary helper must exist.');
const helper = app.slice(start, end);
assert.ok(helper.includes('const rainfallWeeklyTotals = rainfallEligible ? new Map() : null;'),
  'Rainfall windows must remain deduplicated by their start and end dates.');
assert.ok(helper.includes("rainfallWeeklyTotals.set(rainfallMatch[1] + '|' + rainfallMatch[2]"),
  'Duplicate weekly windows must continue to be replaced by their unique date range.');
assert.ok(helper.includes('for (const week of rainfallWeeklyTotals.values()) {'),
  'The deduplicated rainfall windows must be summarized in one pass.');
assert.ok(helper.includes('totalMm += week.amount;') &&
  helper.includes("if (!earliestStart || week.start < earliestStart) earliestStart = week.start;") &&
  helper.includes('if (addedAt && week.start <= addedAt && week.end >= addedAt) addedAtCovered = true;'),
  'The combined summary must preserve rainfall totals and the plant-added-date coverage rule.');
assert.ok(helper.includes('since: addedAt && addedAtCovered ? addedAt : earliestStart'),
  'The displayed rainfall start date must retain the existing coverage rule.');
assert.equal(helper.split('(Array.isArray(plant.logs) ? plant.logs : []).forEach(log => {').length - 1, 1,
  'Water, nutrients and rainfall must share one traversal of the plant journal.');
assert.ok(!app.includes('function getJournalCumulativeRainfall(plant)'),
  'The separate rainfall helper must not trigger a second journal scan.');
console.log('Journal usage and cumulative rainfall summaries share one journal traversal.');
