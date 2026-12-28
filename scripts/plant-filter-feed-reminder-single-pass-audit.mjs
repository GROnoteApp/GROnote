import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('const filtered = [];');
const cardStart = app.indexOf('const cardMarkup = (p, groupLocation', start);
assert.ok(start >= 0 && cardStart > start, 'Plant filtering and card rendering must exist.');
const collectionPass = app.slice(start, cardStart);
assert.ok(collectionPass.includes('const feedReminderByPlantId = new Map();'), 'A single reminder cache must be created for the collection render.');
assert.ok(collectionPass.includes('for (const p of plants) {'), 'Plant selection must use one collection traversal.');
assert.ok(collectionPass.includes('filtered.push(p);'), 'Matching plants must retain their original collection order.');
const selectedIndex = collectionPass.indexOf('filtered.push(p);');
const reminderIndex = collectionPass.indexOf('const reminderLog = getEarliestFeedReminderLog(p);');
assert.ok(reminderIndex > selectedIndex, 'Only plants that pass the view and search filters may have reminder metadata prepared.');
assert.ok(collectionPass.includes("if ((archiveView === 'archived') !== Boolean(p.archivedAt)) continue;") &&
  collectionPass.includes("if (archiveView === 'active' && selectedLocation && (p.location || '') !== selectedLocation) continue;") &&
  collectionPass.includes('if (!searchableText.includes(query)) continue;'),
  'Archive, location and search filtering must remain before reminder preparation.');
assert.ok(collectionPass.includes('GRO_SHORT_DATE_FORMATTER.format(reminderDate)') &&
  collectionPass.includes("const dueLabel = isOverdue ? 'Feed overdue' : 'Feed due today';") &&
  collectionPass.includes('reminderDay.getTime() > feedReminderToday.getTime()'),
  'Reminder display dates, due labels and future-date suppression must be preserved.');
assert.ok(!collectionPass.includes('filtered.forEach(plant =>'),
  'Reminder metadata must not require a second traversal of the filtered collection.');
assert.ok(collectionPass.includes("feedReminderByPlantId.set(String(p.id),"),
  'Reminder markup must remain keyed by plant ID for card rendering.');
console.log('Plant filtering and feed reminder preparation share one collection pass.');
