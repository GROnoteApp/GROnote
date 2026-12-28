import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('const dbPlantById = new Map((dbPlants || []).map(row => [row.id, row]));');
const end = app.indexOf('saveLocalPlantsForCurrentUser(plants);', start);
assert.ok(start >= 0 && end > start, 'Cloud journal enrichment must index its database rows before saving enriched plants.');
const enrichment = app.slice(start, end);
assert.ok(enrichment.includes('const logsByPlantId = new Map();'), 'Journal rows must be grouped by plant ID once.');
assert.ok(enrichment.includes('for (const log of (dbLogs || [])) {') &&
  enrichment.includes('if (!logsByPlantId.has(log.plant_id)) logsByPlantId.set(log.plant_id, []);') &&
  enrichment.includes('logsByPlantId.get(log.plant_id).push(log);'),
  'Each database log must be added to its plant bucket in one traversal.');
assert.ok(enrichment.includes('const row = dbPlantById.get(plant.id);'), 'Plant photo metadata must use the indexed plant row.');
assert.ok(enrichment.includes('const plantLogs = logsByPlantId.get(plant.id) || [];') &&
  enrichment.includes('Promise.all(plantLogs.map(async log => {'),
  'Each plant must enrich only its own indexed journal entries.');
assert.ok(!enrichment.includes('(dbPlants || []).find(') &&
  !enrichment.includes('(dbLogs || []).filter('),
  'Per-plant enrichment must not rescan the full cloud plant or log arrays.');
for (const expected of ['restoreJournalLogStage(log)', 'feedReminderDate: log.feed_reminder_date || \'\'', 'feedReminderMode: log.feed_reminder_mode || \'once\'', 'photos: photoUrls.filter(Boolean), photoPaths']) {
  assert.ok(enrichment.includes(expected), 'Journal enrichment must preserve ' + expected + '.');
}
console.log('Cloud plant rows and journal logs are indexed once for collection enrichment.');
