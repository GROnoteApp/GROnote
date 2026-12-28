import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const start = app.indexOf('function getJournalTankFillDisplay(log) {');
const end = app.indexOf('\n        function getJournalUsageTotals', start);

assert.ok(start >= 0, 'Growth-log HTML formatters must remain present.');
assert.ok(end > start, 'Growth-log formatter extraction boundary must remain valid.');

const formatterSource = app.slice(start, end);
const cacheStart = app.indexOf('const NUTRIENT_BRAND_FORMAT_RULES = Object.freeze(');
const cacheEnd = app.indexOf('\n        function safeJournalPhotoUrl', cacheStart);
assert.ok(cacheStart >= 0 && cacheEnd > cacheStart, 'Cached nutrient brand formatting rules must remain extractable.');
const cacheSource = app.slice(cacheStart, cacheEnd);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[character]));

const context = {
  escapeHtml,
  NUTRIENT_BRANDS_LIBRARY: [{ brand: 'Growth Technology - Clonex Series' }]
};

vm.runInNewContext(
  cacheSource + '\n' + formatterSource + '\n;globalThis.formatters = { getJournalTankFillDisplay, formatGrowthLogText };',
  context
);

const { getJournalTankFillDisplay, formatGrowthLogText } = context.formatters;

const maliciousText = '<img src=x onerror="alert(1)"> & \'quoted\'';
const formattedText = formatGrowthLogText(maliciousText, 'Growth');
assert.equal(
  formattedText,
  '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;quoted&#39;'
);
assert.ok(!formattedText.includes('<img'));
assert.ok(!formattedText.includes('<script'));

const formattedBrand = formatGrowthLogText(
  'Used Growth Technology - Clonex Series: <svg onload=alert(1)>',
  'Feed'
);
assert.ok(formattedBrand.includes('<strong>Growth Technology - Clonex Series:</strong>'));
assert.ok(formattedBrand.includes('&lt;svg onload=alert(1)&gt;'));
assert.ok(!formattedBrand.includes('<svg'));

const feedTankMarkup = getJournalTankFillDisplay({
  type: 'Feed',
  text: 'Tank fill volume: 2 L <img src=x onerror=alert(1)>'
});
assert.ok(feedTankMarkup.includes('2 L &lt;img src=x onerror=alert(1)&gt;'));
assert.ok(!feedTankMarkup.includes('<img'));

const waterMarkup = getJournalTankFillDisplay({
  type: 'Water',
  text: 'Filled tank with 5 L <img src=x onerror=alert(1)>'
});
assert.equal(
  waterMarkup,
  '<p class="text-slate-600 dark:text-slate-400 whitespace-pre-line">Watering can:</p>'
);

const filteredFeedText = formatGrowthLogText(
  'Tank fill volume: 2 L\\nRoutine feeding notes <img src=x onerror=alert(1)>',
  'Feed'
);
assert.ok(!filteredFeedText.includes('Tank fill volume:'));
assert.ok(filteredFeedText.includes('Routine feeding notes &lt;img'));
assert.ok(!filteredFeedText.includes('<img'));

const filteredWaterText = formatGrowthLogText(
  'Filled tank with 5 L pure water\\nWatering notes <svg onload=alert(1)>',
  'Water'
);
assert.ok(!filteredWaterText.includes('Filled tank with'));
assert.ok(filteredWaterText.includes('Watering notes &lt;svg'));
assert.ok(!filteredWaterText.includes('<svg'));

console.log('Growth-log HTML escaping tests passed (17 assertions).');
