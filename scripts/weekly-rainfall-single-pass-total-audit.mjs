import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('async function recordWeeklyOutdoorRainfall(');
const end = app.indexOf('\n        function ', start + 1);
assert.ok(start >= 0 && end > start, 'Weekly outdoor rainfall recorder must exist.');
const rainfall = app.slice(start, end);

for (const requirement of [
  'const rainfallByDate = new Map();',
  'const rainfallDates = Array.isArray(daily.time) ? daily.time : [];',
  'const rainfallAmounts = Array.isArray(daily.precipitation_sum) ? daily.precipitation_sum : [];',
  'for (let index = 0; index < rainfallDates.length; index++) {',
  'rainfallByDate.set(rainfallDates[index], Number(rainfallAmounts[index]));',
  'let totalMm = 0;',
  'const amount = rainfallByDate.get(date);',
  '!rainfallByDate.has(date) || !Number.isFinite(amount)',
  'totalMm += amount;'
]) {
  assert.ok(rainfall.includes(requirement), 'Missing weekly rainfall single-pass requirement: ' + requirement);
}
assert.ok(!rainfall.includes('daily.time || []).map(') &&
  !rainfall.includes('const days = [];') &&
  !rainfall.includes('days.reduce(') &&
  !rainfall.includes('rainfallByDate.get(date)))'),
  'Weekly rainfall totals must not allocate mapped date pairs, a daily-values array or a second reduction pass.');

console.log('Weekly outdoor rainfall mapping and total use direct bounded passes.');
