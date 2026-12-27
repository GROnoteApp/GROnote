import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync('index.html', 'utf8');
const app = readFileSync('app.js', 'utf8');
const serviceWorker = readFileSync('service-worker.js', 'utf8');

const tipStart = html.indexOf('id="plants-journal-tip"');
const tipEnd = html.indexOf('</aside>', tipStart);
assert.ok(tipStart >= 0 && tipEnd > tipStart, 'The optional Plants journal tip must exist.');
const tip = html.slice(tipStart, tipEnd);
assert.ok(tip.includes('Plant help') && tip.includes('Duplicate Plant') && tip.includes('PDF export'), 'The tip must surface the optional journal tools.');
assert.ok(tip.includes('QR/NFC tag tools'), 'The tip must explain optional QR/NFC discovery.');
assert.ok(tip.includes('data-dismiss-plants-journal-tip'), 'The tip must remain dismissible.');
assert.ok(tip.includes('aria-label="Plant journal tip"'), 'The tip must retain its accessible label.');
assert.ok(app.includes("getFloraAccountItem('flora_plants_journal_tip_v2_dismissed') === 'true'"), 'The updated tip must use a new account-scoped dismissal version.');
assert.ok(app.includes("setFloraAccountItem('flora_plants_journal_tip_v2_dismissed', 'true')"), 'Dismissal must persist for the signed-in account.');
assert.ok(!html.includes('id="tab-advanced-tools"'), 'Advanced tools must not create a new main navigation tab.');
assert.ok(!tip.includes('required') && !tip.includes('must complete'), 'Feature discovery must not become a compulsory tutorial.');
assert.ok(html.includes('./app.js?v=20261227-6') && serviceWorker.includes('./app.js?v=20261227-6'), 'The updated app script must be versioned in both online and offline shells.');
assert.ok(serviceWorker.includes("const CACHE_NAME = 'gronote-shell-v161';"), 'The service-worker shell cache must be refreshed.');
console.log('Optional advanced-tool discovery remains contextual, dismissible and outside main navigation.');
