import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync('index.html', 'utf8');
const journalStart = html.indexOf('id="journal-modal"');
const journalEnd = html.indexOf('<!-- MODAL: DELETE PLANT CONFIRMATION -->', journalStart);
assert.ok(journalStart >= 0 && journalEnd > journalStart, 'Plant Journal modal must exist.');

const journal = html.slice(journalStart, journalEnd);
const entryIndex = journal.indexOf('<!-- Add Log Form -->');
const historyIndex = journal.indexOf('<!-- Logs Timeline -->');
assert.ok(entryIndex >= 0 && historyIndex > entryIndex,
  'Add Growth Log Entry must appear before Growth History Timeline so gardeners do not scroll through old entries to add a new one.');
assert.equal((journal.match(/data-gr-journal-log-form/g) || []).length, 1,
  'Plant Journal must contain exactly one Growth Log entry form.');
assert.ok(journal.includes('id="journal-log-submit-button"'),
  'The quick-entry form must retain its submit control.');
assert.ok(journal.includes('id="journal-logs-container" class="max-h-64 overflow-y-auto'),
  'Growth History must remain available in its bounded, independently scrollable timeline.');

console.log('Journal quick-entry order and history-preservation audit passed.');
