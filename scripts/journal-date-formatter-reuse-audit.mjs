import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const formatter = "const GRO_SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('en-GB', {";
const formatterStart = app.indexOf(formatter);
const formatterEnd = app.indexOf('});', formatterStart);
assert.ok(formatterStart >= 0 && formatterEnd > formatterStart,
  'The shared UK reminder date formatter must be initialized once.');
const formatterSource = app.slice(formatterStart, formatterEnd + 3);
assert.ok(formatterSource.includes("day: 'numeric', month: 'short', year: 'numeric'"),
  'The shared formatter must preserve the existing UK short-date options.');

const usage = 'GRO_SHORT_DATE_FORMATTER.format(reminderDate)';
assert.equal((app.match(/GRO_SHORT_DATE_FORMATTER\.format\(reminderDate\)/g) || []).length, 4,
  'Overdue popup, plant cards, journal modal and journal entries must reuse the shared formatter.');
assert.ok(!app.includes("reminderDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })"),
  'Reminder labels must not recreate locale formatters for each date.');
assert.ok(app.includes(usage),
  'Reminder date labels must use the shared formatter.');
console.log('Reminder labels reuse one UK short-date formatter.');
