import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('function showOverdueFeedReminderPopup()');
const end = app.indexOf('\n        }', start);
assert.ok(start >= 0 && end > start, 'The overdue feed reminder popup must exist.');
const popup = app.slice(start, end);

assert.ok(popup.includes('const overduePlants = [];'), 'Overdue plants must be collected into one output array.');
assert.ok(popup.includes('for (const plant of plants) {'), 'Plant eligibility must be checked in a direct collection pass.');
assert.ok(popup.includes('if (plant.archivedAt) continue;'), 'Archived plants must remain excluded.');
assert.ok(popup.includes('const reminderLog = getEarliestFeedReminderLog(plant);') &&
  popup.includes('if (!reminderLog) continue;'), 'Plants without a feed reminder must remain excluded.');
assert.ok(popup.includes('parts.length === 3 && parts.every(Number.isFinite)') &&
  popup.includes('new Date(reminderLog.feedReminderDate)'), 'Date-only parsing and fallback parsing must be preserved.');
assert.ok(popup.includes('if (Number.isNaN(reminderDate.getTime())) continue;'), 'Invalid reminder dates must remain excluded.');
assert.ok(popup.includes('reminderDate.setHours(0, 0, 0, 0);') &&
  popup.includes('if (reminderDate.getTime() >= today.getTime()) continue;'),
  'Reminder comparisons must remain at local-day precision and exclude today or future dates.');
assert.ok(popup.includes('GRO_SHORT_DATE_FORMATTER.format(reminderDate)') &&
  popup.includes('overduePlants.push({'), 'Overdue rows must retain their formatted date and plant details.');
assert.ok(!popup.includes('plants.flatMap('), 'Popup collection must not allocate one temporary array per plant.');
console.log('Overdue feed reminder popup collects eligible plants in one direct pass.');
