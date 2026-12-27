import fs from 'node:fs';
import assert from 'node:assert/strict';

const source = fs.readFileSync('scripts/garden-backup.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const serviceWorker = fs.readFileSync('service-worker.js', 'utf8');
const requirements = [
  ['export only the signed-in account records', /\.eq\('user_id', userId\)/.test(source)],
  ['export all four account-owned data tables', ['plants', 'plant_logs', 'user_plant_locations', 'feed_reminders'].every(table => source.includes("'" + table + "'"))],
  ['paginate database reads with a bounded row limit', source.includes('PAGE_SIZE = 500') && source.includes('MAX_ROWS_PER_TABLE = 50000') && source.includes('.range(offset, offset + PAGE_SIZE - 1)')],
  ['refuse export while account changes remain unsynced', source.includes('queue?.dirty || queue?.profileDirty || queue?.plantLibraryDirty || queue?.locationsDirty')],
  ['refuse export while offline', source.includes('if (!navigator.onLine)')],
  ['recheck account identity after cloud reads and before download', (source.match(/accountIsStillCurrent\(userId, client\)/g) || []).length >= 4],
  ['include original photos from the private journal-photos bucket', source.includes("const BUCKET = 'journal-photos'") && source.includes('.storage.from(BUCKET).download(path)')],
  ['restrict photo paths to the signed-in user folder', source.includes('segments[0] !== userId') && source.includes("segment === '..'")],
  ['fail the entire export if a photo cannot be downloaded', source.includes('A journal photo could not be downloaded') && source.includes('No backup was downloaded.')],
  ['exclude credentials and temporary signed URLs', !/supabaseKey|publishableKey|service_role|createSignedUrl|signedUrl/i.test(source)],
  ['include a versioned manifest and structured records', source.includes("format: 'GROnote Garden Backup'") && source.includes('formatVersion: BACKUP_VERSION') && source.includes('records/garden-data.json')],
  ['load the backup feature from the application page', html.includes('./scripts/garden-backup.js?v=20261227-3')],
  ['show nightly automatic backup status and retained restore points', source.includes("from('garden_backup_runs')") && source.includes('gr-garden-auto-backup-status') && source.includes('7 daily, 4 weekly and 3 monthly restore points')],
  ['place Garden Backup outside administrator-only settings', source.includes("document.getElementById('view-settings')") && source.includes('const insertionParent = adminSettings?.parentElement || settingsView') && source.includes('insertionParent.insertBefore(panel, adminSettings || insertionParent.firstChild)')],
  ['include the exact versioned backup script in the offline app shell', serviceWorker.includes("'./scripts/garden-backup.js?v=20261227-3'")],
  ['reject unsafe photo paths and ZIP32 size overflow', source.includes("segment === '..'") && source.includes("path.startsWith('https://')") && source.includes('0xffffffff')],
  ['create a ZIP archive without an external runtime dependency', source.includes('function zipStore(files)') && source.includes('0x04034b50') && source.includes('0x02014b50') && source.includes('0x06054b50')]
];

let failed = false;
for (const [label, passed] of requirements) {
  console.log((passed ? 'PASS ' : 'FAIL ') + label);
  if (!passed) failed = true;
}
assert.equal(failed, false, 'Garden backup export boundary audit failed.');
console.log('Garden backup export boundary audit passed (' + requirements.length + ' checks).');
