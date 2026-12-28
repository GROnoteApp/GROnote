import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('const dbPlantById = new Map((dbPlants || []).map(row => [String(row.id), row]));');
const compostStart = app.indexOf('const localCompostNeedsCloudSync', start);
const logIndexStart = app.indexOf('const logsByPlantId = new Map();', compostStart);
const end = app.indexOf('saveLocalPlantsForCurrentUser(plants);', logIndexStart);
assert.ok(start >= 0 && compostStart > start && logIndexStart > compostStart && end > logIndexStart,
  'The cloud plant index must be shared by compost reconciliation and background journal enrichment.');
const indexedCloudData = app.slice(start, end);
assert.ok(indexedCloudData.includes('const cloudRow = dbPlantById.get(String(plant.id));'),
  'Compost reconciliation must use the indexed cloud plant row rather than scanning dbPlants.');
assert.ok(indexedCloudData.includes('const row = dbPlantById.get(String(plant.id));'),
  'Plant photo enrichment must reuse the same indexed cloud plant row.');
assert.ok(indexedCloudData.includes('for (const log of (dbLogs || [])) {') &&
  indexedCloudData.includes('if (!logsByPlantId.has(log.plant_id)) logsByPlantId.set(log.plant_id, []);') &&
  indexedCloudData.includes('logsByPlantId.get(log.plant_id).push(log);'),
  'Each database log must be added to its plant bucket in one traversal.');
assert.ok(indexedCloudData.includes('const plantLogs = logsByPlantId.get(plant.id) || [];') &&
  indexedCloudData.includes('Promise.all(plantLogs.map(async log => {'),
  'Each plant must enrich only its own indexed journal entries.');
assert.ok(!indexedCloudData.includes('(dbPlants || []).find(') &&
  !indexedCloudData.includes('(dbLogs || []).filter('),
  'Per-plant enrichment must not rescan the full cloud plant or log arrays.');
for (const expected of ['restoreJournalLogStage(log)', 'feedReminderDate: log.feed_reminder_date || \'\'', 'feedReminderMode: log.feed_reminder_mode || \'once\'', 'photos: photoUrls.filter(Boolean), photoPaths']) {
  assert.ok(indexedCloudData.includes(expected), 'Journal enrichment must preserve ' + expected + '.');
}
console.log('Cloud plant and journal indexes are reused across compost reconciliation and collection enrichment.');
