import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('const localPlantsById = new Map(localPlants.map(plant => [String(plant.id), plant]));');
const loadedStart = app.indexOf('const loadedPlants = [];', start);
const loadedEnd = app.indexOf('if (!currentUser || currentUser.id !== requestedUserId) return;', loadedStart);
assert.ok(start >= 0 && loadedStart > start && loadedEnd > loadedStart,
  'The local plant index must be available before cloud plant rows are enriched.');
const loadedPlants = app.slice(loadedStart, loadedEnd);
assert.ok(loadedPlants.includes("archivedAt: p.archived_at || (hasPendingPlantChanges ? (localPlantsById.get(String(p.id)) || {}).archivedAt : '') || ''"),
  'Legacy local compost state must continue to use the local plant index.');
assert.ok(loadedPlants.includes("location: p.location || (localPlantsById.get(String(p.id)) || {}).location || ''"),
  'Missing cloud locations must fall back to the indexed local plant record.');
assert.ok(!loadedPlants.includes('localPlants.find('),
  'Cloud plant loading must not scan all local plants for each cloud row.');
console.log('Cloud plant loading reuses the local plant index for archived state and location fallback.');
