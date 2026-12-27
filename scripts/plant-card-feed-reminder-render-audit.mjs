import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const cacheStart = app.indexOf('const feedReminderByPlantId = new Map();');
const cardStart = app.indexOf('const cardMarkup = (p, groupLocation');
const cardEnd = app.indexOf("// The Compost bin is grouped by each plant's sowing year", cardStart);
assert.ok(cacheStart >= 0 && cardStart > cacheStart && cardEnd > cardStart, 'Feed reminder metadata must be prepared before plant-card rendering.');
const cache = app.slice(cacheStart, cardStart);
const card = app.slice(cardStart, cardEnd);

assert.ok(cache.includes('filtered.forEach(plant =>'), 'Only plants in the current collection view should be prepared.');
assert.ok(cache.includes("log.type === 'Feed' && log.feedReminderDate"), 'Only dated Feed journal entries should be considered.');
assert.ok(cache.includes('.sort((a, b) => String(a.feedReminderDate).localeCompare(String(b.feedReminderDate)))[0]'), 'The earliest feed reminder must retain the existing selection rule.');
assert.ok(cache.includes("toLocaleDateString('en-GB'"), 'Reminder dates must retain the existing UK display format.');
assert.ok(cache.includes("'Feed overdue'") && cache.includes("'Feed due today'"), 'Overdue and due-today labels must remain distinct.');
assert.ok(cache.includes('reminderDay.getTime() > feedReminderToday.getTime()'), 'Future reminders must remain hidden from plant cards.');
assert.ok(cache.includes('Number.isNaN(reminderDate.getTime())'), 'Invalid reminder dates must be ignored safely.');
assert.ok(!card.includes('.filter(log => log.type === \'Feed\''), 'Plant cards must not repeatedly filter journal entries for reminders.');
assert.ok(!card.includes('.sort((a, b) => String(a.feedReminderDate)'), 'Plant cards must not repeatedly sort reminder entries.');
assert.ok(!card.includes('new Date()'), 'Plant cards must not recalculate the current date individually.');
assert.ok(card.includes("feedReminderByPlantId.get(String(p.id)) || ''"), 'Cards must render the cached reminder markup for their plant.');
console.log('Plant-card feed reminder metadata is prepared once per collection render.');
