import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const rendererStart = app.indexOf('function renderJournalLogs(p)');
const rendererEnd = app.indexOf('// Handle both growth-log actions through one delegated listener.', rendererStart);
assert.ok(rendererStart >= 0 && rendererEnd > rendererStart, 'Growth journal renderer must exist.');
const renderer = app.slice(rendererStart, rendererEnd);

assert.ok(renderer.includes('formattedText: formatGrowthLogText(log.text, log.type)'),
  'Each visible timeline entry must have its formatted text prepared once.');
const timelineTemplateStart = renderer.indexOf('container.innerHTML = usageSummary + timelineLogs.map');
assert.ok(timelineTemplateStart >= 0, 'The journal timeline template must exist.');
const timelineTemplate = renderer.slice(timelineTemplateStart);
assert.ok(!timelineTemplate.includes('formatGrowthLogText('),
  'The HTML template must consume preformatted text without repeating the growth-log formatter.');
assert.ok(renderer.includes('stageLabel, formattedText }, timelineIndex'),
  'The timeline template must consume the precomputed formatted text.');
assert.ok(renderer.includes('formattedText ? \'<p class="text-slate-600 dark:text-slate-400 whitespace-pre-line">\' + formattedText + \'</p>\' : \'\''),
  'The template must render the preformatted text without changing its markup.');
assert.ok(renderer.includes('const timelineLogs = [];') &&
  (renderer.includes('p.logs.forEach((log, originalIndex) => {') || renderer.includes('for (let originalIndex = 0; originalIndex < p.logs.length; originalIndex++) {')),
  'Timeline records must be prepared in one pass over the original journal entries.');
assert.ok((renderer.includes('if (addedAtSortDate !== null && sortDate !== null && sortDate < addedAtSortDate) return;') || renderer.includes('if (addedAtSortDate !== null && sortDate !== null && sortDate < addedAtSortDate) continue;')),
  'Entries dated before the plant was added must still be excluded.');
assert.ok(renderer.indexOf('sortDate < addedAtSortDate') < renderer.indexOf('formattedText: formatGrowthLogText'),
  'Entries excluded from the timeline must not incur text-formatting work.');
assert.ok(renderer.includes('timelineLogs.push({') && renderer.includes('timelineLogs.sort('),
  'Visible entries must be collected once and sorted after preparation.');
assert.ok(!renderer.includes('.map((log, originalIndex)') &&
  !renderer.includes('.filter(({ sortDate })') &&
  !renderer.includes('.map(entry => ({'),
  'Timeline preparation must not allocate intermediate map/filter/map arrays.');

const formatterStart = app.indexOf('function formatGrowthLogText(text, type)');
const formatterEnd = app.indexOf('function getJournalUsageTotals(plant)', formatterStart);
assert.ok(formatterStart >= 0 && formatterEnd > formatterStart, 'Growth log formatter must exist.');
const formatter = app.slice(formatterStart, formatterEnd);
assert.ok(formatter.includes('let formatted = escapeHtml(sourceText)'),
  'User-authored growth log text must remain escaped before trusted formatting markup is added.');
assert.ok(formatter.includes('for (const rule of NUTRIENT_BRAND_FORMAT_RULES) {'),
  'Trusted nutrient-brand emphasis must use the cached formatting rules.');
assert.ok(!formatter.includes('escapeHtml(item.brand)'),
  'Static nutrient brand labels must not be escaped again for every journal entry.');

console.log('Growth journal text is formatted once per visible timeline entry.');
