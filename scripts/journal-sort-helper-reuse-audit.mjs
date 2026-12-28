import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const app = readFileSync('app.js', 'utf8');
const helperStart = app.indexOf('const JOURNAL_GROWTH_STAGE_ORDER = Object.freeze(');
const rendererStart = app.indexOf('function renderJournalLogs(p) {');
assert.ok(helperStart >= 0 && rendererStart > helperStart,
  'Journal sorting helpers must be declared once before the renderer.');
const sharedHelpers = app.slice(helperStart, rendererStart);
const rendererEnd = app.indexOf('// Handle both growth-log actions through one delegated listener.', rendererStart);
assert.ok(rendererEnd > rendererStart, 'Journal renderer boundary must remain valid.');
const renderer = app.slice(rendererStart, rendererEnd);

assert.ok(sharedHelpers.includes("Object.freeze(['Cutting', 'Seedling', 'Vegetative', 'Flowering'])"),
  'The shared growth-stage order must remain immutable and preserve the existing sequence.');
assert.ok(sharedHelpers.includes('function getGrowthLogSortDate(rawDate) {'),
  'The journal date parser must be a shared function.');
assert.ok(!renderer.includes('const getGrowthLogSortDate ='),
  'The date parser must not be recreated inside each journal render.');
assert.ok(!renderer.includes('const stageOrder ='),
  'The growth-stage array must not be recreated inside each journal render.');
assert.ok(renderer.includes('getGrowthLogSortDate(log.date)') &&
  renderer.includes('JOURNAL_GROWTH_STAGE_ORDER.indexOf(stageLabel)') &&
  renderer.includes('JOURNAL_GROWTH_STAGE_ORDER.length'),
  'The renderer must use the shared date parser and stage order.');

const context = {};
vm.runInNewContext(sharedHelpers + '\n;globalThis.helpers = { getGrowthLogSortDate, JOURNAL_GROWTH_STAGE_ORDER };', context);
const { getGrowthLogSortDate } = context.helpers;
assert.equal(getGrowthLogSortDate(null), null);
assert.equal(getGrowthLogSortDate(''), null);
assert.equal(getGrowthLogSortDate(123456), 123456);
assert.equal(getGrowthLogSortDate(Number.NaN), null);
assert.equal(getGrowthLogSortDate('2026-12-28'), Date.UTC(2026, 11, 28));
assert.equal(getGrowthLogSortDate('28/12/2026'), Date.UTC(2026, 11, 28));
assert.equal(getGrowthLogSortDate('28-12-2026'), Date.UTC(2026, 11, 28));
assert.equal(getGrowthLogSortDate('2026-02-30'), null);
assert.equal(getGrowthLogSortDate('not a date'), null);
assert.equal(Array.from(context.helpers.JOURNAL_GROWTH_STAGE_ORDER).join('|'),
  'Cutting|Seedling|Vegetative|Flowering');

console.log('Journal timeline reuses shared date and growth-stage sorting helpers.');
