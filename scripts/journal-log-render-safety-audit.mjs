import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');

const rendererStart = app.indexOf('function renderJournalLogs(p)');
const rendererEnd = app.indexOf('// Handle both growth-log actions through one delegated listener.', rendererStart);
assert.ok(rendererStart >= 0 && rendererEnd > rendererStart, 'Growth journal log renderer must exist.');
const renderer = app.slice(rendererStart, rendererEnd);

assert.ok(renderer.includes("const container = document.getElementById('journal-logs-container')"),
  'Growth log renderer must target the dedicated journal container.');
const sharedStageOrder = app.indexOf("const JOURNAL_GROWTH_STAGE_ORDER = Object.freeze(['Cutting', 'Seedling', 'Vegetative', 'Flowering']);");
assert.ok(sharedStageOrder >= 0 && sharedStageOrder < rendererStart,
  'Growth stage ordering must be shared outside the renderer.');
assert.ok(renderer.includes('JOURNAL_GROWTH_STAGE_ORDER.indexOf(stageLabel)'),
  'Each log must resolve its stage rank from the shared stage order.');
assert.ok(renderer.includes('stageRank: knownStageIndex === -1 ? JOURNAL_GROWTH_STAGE_ORDER.length : knownStageIndex'),
  'Growth stage ranks must be precomputed once per log.');
assert.ok(renderer.includes('stageLabel:') === false, 'Stage labels should be computed once in the timeline mapping, not as a repeated comparator operation.');
assert.ok(renderer.includes('a.stageRank !== b.stageRank'), 'Timeline sorting must compare precomputed stage ranks.');
assert.ok(renderer.includes('a.stageLabel !== b.stageLabel'), 'Timeline sorting must compare precomputed stage labels.');
assert.ok(!renderer.includes('const stageOrder = [\'Cutting\', \'Seedling\', \'Vegetative\', \'Flowering\'];\n                    const stageA'), 'The sort comparator must not rebuild the stage order.');
const timelineAssignment = ['container.', 'innerHTML', ' = usageSummary + timelineLogs.map'].join('');
assert.ok(renderer.includes(timelineAssignment),
  'Growth log timeline renderer must remain covered by this audit.');

for (const [label, requirement] of [
  ['growth stages', "escapeHtml(stageLabel || 'Other updates')"],
  ['log type labels', "escapeHtml(log.type || 'Growth')"],
  ['log dates', "escapeHtml(log.date ? String(log.date).split(/[T ]/)[0] : 'Date not set')"],
  ['plant identifiers', 'data-journal-plant-id="${escapeHtml(String(p.id))}"'],
  ['log identifiers', 'data-journal-log-id="${escapeHtml(log.id || \'\')}"'],
  ['repeat-feed dates', "escapeHtml(reminderLabel)"],
  ['log text formatting', 'formatGrowthLogText(log.text, log.type)'],
  ['tank-fill display', 'getJournalTankFillDisplay(log)']
]) {
  assert.ok(renderer.includes(requirement), 'Growth log renderer must safely handle ' + label + '.');
}

const tankFillStart = app.indexOf('function getJournalTankFillDisplay(log)');
const tankFillEnd = app.indexOf('function formatGrowthLogText(text, type)', tankFillStart);
assert.ok(tankFillStart >= 0 && tankFillEnd > tankFillStart, 'Tank-fill formatter must exist.');
const tankFill = app.slice(tankFillStart, tankFillEnd);
assert.ok(tankFill.includes('escapeHtml(match[1] + \' \' + match[2])'),
  'Tank-fill values from saved logs must be HTML-escaped.');

const textStart = app.indexOf('function formatGrowthLogText(text, type)');
const textEnd = app.indexOf('function getJournalUsageTotals(plant)', textStart);
assert.ok(textStart >= 0 && textEnd > textStart, 'Growth log text formatter must exist.');
const textFormatter = app.slice(textStart, textEnd);
assert.ok(textFormatter.includes('let formatted = escapeHtml(sourceText)'),
  'User-authored growth log text must be escaped before trusted formatting markup is added.');

const photoStart = app.indexOf('function renderJournalLogPhotos(log, plantId, originalIndex)');
const photoEnd = app.indexOf('function toggleJournalLocationMenu()', photoStart);
assert.ok(photoStart >= 0 && photoEnd > photoStart, 'Growth log photo renderer must exist.');
const photoRenderer = app.slice(photoStart, photoEnd);
for (const requirement of [
  'safeJournalPhotoUrl(log.photos[photoIndex])',
  'escapeHtml(photoUrl)',
  'escapeHtml(encodeInlineArgument(plantId))',
  'escapeHtml(encodeInlineArgument(log.id || originalIndex))',
  'target="_blank" rel="noopener noreferrer"'
]) {
  assert.ok(photoRenderer.includes(requirement), 'Growth log photos must retain safe rendering requirement: ' + requirement);
}

const actionStart = app.indexOf("document.addEventListener('click', (event) => {", rendererEnd);
const actionEnd = app.indexOf('let pendingJournalPlantIconImage', actionStart);
assert.ok(actionStart >= 0 && actionEnd > actionStart, 'Growth log delegated action handler must exist.');
const actionHandler = app.slice(actionStart, actionEnd);
for (const requirement of [
  "event.target?.closest?.('#journal-logs-container [data-journal-action]')",
  "getAttribute('data-journal-plant-id')",
  "getAttribute('data-journal-log-id')",
  "if (!plantId || !logId) return;",
  "getAttribute('data-journal-action') === 'edit'",
  "getAttribute('data-journal-action') === 'delete'"
]) {
  assert.ok(actionHandler.includes(requirement), 'Growth log actions must retain validated delegation: ' + requirement);
}
assert.ok(!/\sonclick\s*=/i.test(renderer), 'Growth log controls must not use inline event-handler attributes.');

console.log('Growth journal log rendering and action safety audit passed.');
