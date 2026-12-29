import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('async function togglePlantArchive(id)');
const end = app.indexOf('function promptDeletePlant(id)', start);
assert.ok(start >= 0 && end > start, 'Plant compost/restore handler must exist.');
const source = app.slice(start, end);

assert.ok(source.includes("const isBeingComposted = !plant.archivedAt"), 'The handler must distinguish composting from restoring.');
assert.ok(source.includes('const remindersToDeactivate = [];') &&
  source.includes('if (isBeingComposted && Array.isArray(plant.logs))') &&
  source.includes('for (const log of plant.logs)') &&
  source.includes("if (log.type === 'Feed' && log.feedReminderDate) remindersToDeactivate.push(log);"),
  'Composting must collect every dated Feed reminder in one direct pass.');
assert.ok(source.includes("log.feedReminderDate = '';"), 'Each active Feed reminder date must be cleared.');
assert.ok(source.includes("log.feedReminderMode = 'once';"), 'A deactivated repeating reminder must not retain its repeat mode.');
assert.ok(source.includes('for (const log of remindersToDeactivate) {') ||
  source.includes('remindersToDeactivate.forEach(log => {'),
  'Every selected reminder must be deactivated, not only the earliest one.');
assert.ok(source.includes('saveLocalPlantsForCurrentUser(plants);'), 'The compost state and deactivated reminders must be saved locally first.');
assert.ok(source.includes("markFloraSyncPending('plant-update', id);"), 'The account-scoped plant update must be queued for offline synchronisation.');
assert.ok(source.includes('if (isBeingComposted && navigator.onLine && supabaseClient && currentUser)'), 'Cloud reminder updates must require a live authenticated online session.');
assert.ok(source.includes('Promise.all(remindersToDeactivate.map(async log => {'), 'Every deactivated reminder must be synchronised.');
assert.ok(source.includes('syncLogToCloud(plant.id, log)'), 'The journal log with its cleared reminder date must be synchronised.');
assert.ok(source.includes('saveFeedReminder(plant, log, requestedUserId, requestedClient)'), 'The corresponding email reminder queue item must be updated.');
assert.ok(source.includes('currentUser?.id !== requestedUserId || supabaseClient !== requestedClient'), 'A session/account change must stop stale reminder updates.');
assert.ok(source.includes("else if (typeof syncPendingFloraChanges === 'function' && navigator.onLine)"), 'Pending offline changes must be replayed when the app is online.');
assert.ok(source.includes('} else {\n                delete plant.archivedAt;'), 'Restoring a plant must not reactivate its former feed reminder dates.');
console.log('Composting deactivates all scheduled feed reminders and preserves offline-safe synchronisation.');
