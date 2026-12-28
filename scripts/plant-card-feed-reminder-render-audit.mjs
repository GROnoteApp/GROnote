import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const filterStart = app.indexOf('const filtered = [];');
const cardStart = app.indexOf('const cardMarkup = (p, groupLocation');
const cardEnd = app.indexOf("// The Compost bin is grouped by each plant's sowing year", cardStart);
assert.ok(filterStart >= 0 && cardStart > filterStart && cardEnd > cardStart, 'Feed reminder metadata must be prepared before plant-card rendering.');
const cache = app.slice(filterStart, cardStart);
const card = app.slice(cardStart, cardEnd);
const reminderStart = cache.indexOf('const reminderLog = getEarliestFeedReminderLog(p);');
const reminderEnd = cache.indexOf('\n            }', reminderStart);
assert.ok(cache.includes('for (const p of plants) {') && reminderStart > cache.indexOf('filtered.push(p);') && reminderEnd > reminderStart,
  'Feed reminder metadata must be prepared inside the same pass that selects visible plants.');
const reminderCache = cache.slice(reminderStart, reminderEnd);
const helperStart = app.indexOf('function getEarliestFeedReminderLog(plant) {');
const popupStart = app.indexOf('function showOverdueFeedReminderPopup()', helperStart);
assert.ok(helperStart >= 0 && popupStart > helperStart, 'The shared earliest-feed lookup must be defined before popup use.');
const helper = app.slice(helperStart, popupStart);
assert.ok(helper.includes("log.type !== 'Feed' || !log.feedReminderDate"), 'The shared lookup must consider only dated Feed entries.');
assert.ok(helper.includes('candidateDate.localeCompare(earliestDate) < 0'), 'The shared lookup must preserve locale-aware earliest-date selection.');
assert.ok(!helper.includes('.sort(') && !helper.includes('.filter('), 'The shared lookup must select the earliest entry in a single pass.');
assert.equal((app.match(/getEarliestFeedReminderLog\((?:plant|p)\)/g) || []).length, 5, 'Plant cards, the overdue popup, journal modal and reminder manager must use the shared lookup, plus its declaration.');
assert.ok(!reminderCache.includes('.filter(') && !reminderCache.includes('.sort('), 'The reminder pass must not allocate filtered or sorted reminder arrays.');
const journalStart = app.indexOf('function openJournalModal(id)');
const journalReminderStart = app.indexOf('const journalFeedReminder =', journalStart);
const journalReminderEnd = app.indexOf(';', journalReminderStart);
assert.ok(journalStart >= 0 && journalReminderStart > journalStart && journalReminderEnd > journalReminderStart, 'The journal modal must prepare its reminder label.');
const journalReminderSource = app.slice(journalReminderStart, journalReminderEnd + 1);
assert.ok(journalReminderSource.includes('getEarliestFeedReminderLog(p)'), 'The journal modal must use the shared earliest-feed lookup.');
assert.ok(!journalReminderSource.includes('.filter(') && !journalReminderSource.includes('.sort('), 'The journal modal must not allocate and sort a filtered reminder array.');
const managerStart = app.indexOf('function manageJournalFeedReminder()');
const managerEnd = app.indexOf('function closeFeedReminderManager()', managerStart + 1);
assert.ok(managerStart >= 0 && managerEnd > managerStart, 'The feed reminder manager must exist.');
const manager = app.slice(managerStart, managerEnd);
assert.ok(manager.includes('getEarliestFeedReminderLog(plant)'), 'The feed reminder manager must use the shared earliest-feed lookup.');
assert.ok(!manager.includes('.filter(') && !manager.includes('.sort('), 'The feed reminder manager must not allocate and sort a filtered reminder array.');


assert.ok(reminderCache.includes('GRO_SHORT_DATE_FORMATTER.format(reminderDate)'), 'Reminder dates must use the shared UK display formatter.');
assert.ok(reminderCache.includes("'Feed overdue'") && reminderCache.includes("'Feed due today'"), 'Overdue and due-today labels must remain distinct.');
assert.ok(reminderCache.includes('reminderDay.getTime() > feedReminderToday.getTime()'), 'Future reminders must remain hidden from plant cards.');
assert.ok(reminderCache.includes('Number.isNaN(reminderDate.getTime())'), 'Invalid reminder dates must be ignored safely.');
assert.ok(!card.includes('.filter(log => log.type === \'Feed\''), 'Plant cards must not repeatedly filter journal entries for reminders.');
assert.ok(!card.includes('.sort((a, b) => String(a.feedReminderDate)'), 'Plant cards must not repeatedly sort reminder entries.');
assert.ok(!card.includes('new Date()'), 'Plant cards must not recalculate the current date individually.');
assert.ok(card.includes('feedReminderByPlantId.get(plantId) || \'\''), 'Cards must render the cached reminder markup for their plant.');
console.log('Plant-card feed reminder metadata is prepared once per collection render.');
