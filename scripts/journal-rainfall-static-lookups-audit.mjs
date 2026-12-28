import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const app = readFileSync('app.js', 'utf8');
const constantsStart = app.indexOf('const JOURNAL_RAINFALL_LOG_TYPES = new Set([');
const functionStart = app.indexOf('function getJournalUsageTotals(plant)', constantsStart);
const functionEnd = app.indexOf('function formatJournalVolume(ml)', functionStart);
assert.ok(constantsStart >= 0 && functionStart > constantsStart && functionEnd > functionStart,
  'Rainfall lookup constants must be declared once before the combined journal summary helper.');
const constants = app.slice(constantsStart, functionStart);
const helper = app.slice(functionStart, functionEnd);

assert.ok(constants.includes("new Set(['Weather', 'Rainfall'])"),
  'Only Weather and Rainfall journal entries must be considered.');
assert.ok(constants.includes('const JOURNAL_RAINFALL_SUMMARY_PATTERN = /Rainfall for'),
  'The weekly rainfall expression must be compiled once outside the helper.');
assert.ok(helper.includes('JOURNAL_RAINFALL_LOG_TYPES.has(log.type)') &&
  helper.includes('match(JOURNAL_RAINFALL_SUMMARY_PATTERN)'),
  'The combined summary helper must reuse the shared Set and regular expression.');
assert.ok(!helper.includes("['Weather', 'Rainfall'].includes(log.type)") &&
  !helper.includes('const pattern = /Rainfall for'),
  'The combined summary helper must not recreate lookup arrays or regexes for each journal render.');

const context = {};
vm.runInNewContext(constants + '\n;globalThis.lookups = { JOURNAL_RAINFALL_LOG_TYPES, JOURNAL_RAINFALL_SUMMARY_PATTERN };', context);
assert.equal(context.lookups.JOURNAL_RAINFALL_LOG_TYPES.has('Weather'), true);
assert.equal(context.lookups.JOURNAL_RAINFALL_LOG_TYPES.has('Rainfall'), true);
assert.equal(context.lookups.JOURNAL_RAINFALL_LOG_TYPES.has('Feed'), false);
const match = 'Rainfall for 2026-06-01 to 2026-06-07: 12.5 mm total'.match(context.lookups.JOURNAL_RAINFALL_SUMMARY_PATTERN);
assert.ok(match, 'The shared expression must still parse a weekly rainfall summary.');
assert.equal(match[1], '2026-06-01');
assert.equal(match[2], '2026-06-07');
assert.equal(match[3], '12.5');

console.log('Journal rainfall log types and summary pattern are reused.');
