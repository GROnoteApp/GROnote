import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const rendererStart = app.indexOf('function renderJournalLogs(p)');
const rendererEnd = app.indexOf('// Handle both growth-log actions through one delegated listener.', rendererStart);
assert.ok(rendererStart >= 0 && rendererEnd > rendererStart, 'Journal renderer must exist.');
const renderer = app.slice(rendererStart, rendererEnd);

const loopStart = Math.max(renderer.indexOf('p.logs.forEach((log, originalIndex) => {'), renderer.indexOf('for (let originalIndex = 0; originalIndex < p.logs.length; originalIndex++) {'));
const dateGuard = Math.max(renderer.indexOf('if (addedAtSortDate !== null && sortDate !== null && sortDate < addedAtSortDate) return;'), renderer.indexOf('if (addedAtSortDate !== null && sortDate !== null && sortDate < addedAtSortDate) continue;'));
const formatter = renderer.indexOf('formattedText: formatGrowthLogText(log.text, log.type)');
const push = renderer.indexOf('timelineLogs.push({');
const sort = renderer.indexOf('timelineLogs.sort(');
assert.ok(renderer.includes('const timelineLogs = [];') &&
  loopStart >= 0 && dateGuard > loopStart && push > dateGuard && formatter > push && sort > formatter,
  'Each journal entry must be date-checked, formatted and collected in one pass before sorting.');
assert.ok(!renderer.includes('.map((log, originalIndex)') &&
  !renderer.includes('.filter(({ sortDate })') &&
  !renderer.includes('.map(entry => ({'),
  'Timeline preparation must not create intermediate map/filter/map arrays.');
assert.ok(renderer.includes('originalIndex,') &&
  renderer.includes('return (b.sortDate ?? 0) - (a.sortDate ?? 0) || a.originalIndex - b.originalIndex;'),
  'Stable legacy ordering for equal or missing dates must be preserved.');
assert.ok(renderer.includes('stageRank: knownStageIndex === -1 ? JOURNAL_GROWTH_STAGE_ORDER.length : knownStageIndex'),
  'Precomputed growth-stage ranking must be retained.');

console.log('Journal timeline records are prepared in one pass before sorting.');
