import fs from 'node:fs';
import assert from 'node:assert/strict';

const source = fs.readFileSync('scripts/garden-backup.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const serviceWorker = fs.readFileSync('service-worker.js', 'utf8');
const requirements = [
  ['show automatic cloud backup status in Settings', source.includes("from('garden_backup_runs')") && source.includes('gr-garden-auto-backup-status')],
  ['show the nightly schedule and retention policy', source.includes('03:45 UTC') && source.includes('7 daily, 4 weekly and 3 monthly backup snapshots')],
  ['scope status reads to the signed-in account', source.includes(".eq('user_id', user.id)")],
  ['provide a working status refresh control', source.includes("addEventListener('click', refreshAutomaticBackupStatus)")],
  ['place backup status outside administrator-only settings', source.includes("getElementById('view-settings')") && source.includes('insertionParent.insertBefore(panel, adminSettings || insertionParent.firstChild)')],
  ['do not offer a manual ZIP export or download action', !/function buildBackup|function zipStore|Download garden backup|gr-garden-backup-download|createObjectURL|\.download =/.test(source)],
  ['do not load a manual export script or cache entry', !html.includes('garden-backup.js?v=20261227-3') && html.includes('garden-backup.js?v=20261227-5') && !serviceWorker.includes('garden-backup.js?v=20261227-3') && serviceWorker.includes('garden-backup.js?v=20261227-5')],
  ['remove the ZIP restore facility and all app/offline-shell references', !fs.existsSync('scripts/garden-backup-restore.js') && !html.includes('garden-backup-restore.js') && !serviceWorker.includes('garden-backup-restore.js')]
];
let failed = false;
for (const [label, passed] of requirements) {
  console.log((passed ? 'PASS ' : 'FAIL ') + label);
  if (!passed) failed = true;
}
assert.equal(failed, false, 'Automatic-only garden backup UI audit failed.');
console.log('Automatic-only garden backup UI audit passed (' + requirements.length + ' checks).');
