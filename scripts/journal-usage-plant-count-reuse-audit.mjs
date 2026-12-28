import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('function getJournalUsageTotals(plant) {');
const end = app.indexOf('function formatJournalVolume(ml)', start);
assert.ok(start >= 0 && end > start, 'Journal usage totals helper must exist.');
const helper = app.slice(start, end);

const plantLoop = helper.indexOf('journalPlants.forEach(plant => {');
const quantity = helper.indexOf('const plantCount = Math.max(1, Number(plant.quantity) || 1);');
const logLoop = helper.indexOf('(Array.isArray(plant.logs) ? plant.logs : []).forEach(log => {');
assert.ok(plantLoop >= 0 && quantity > plantLoop && logLoop > quantity,
  'Plant quantity must be resolved once inside the plant loop and before iterating journal entries.');
assert.equal((helper.match(/const plantCount =/g) || []).length, 1,
  'Plant quantity must not be recalculated for every journal entry.');
assert.ok(helper.includes('perPlantMl * plantCount'),
  'Per-plant watering amounts must still scale by the saved plant quantity.');
assert.ok(helper.includes('doseMl * plantCount'),
  'Per-plant nutrient dosages must still scale by the saved plant quantity.');

console.log('Journal usage totals reuse plant quantity across all entries.');
