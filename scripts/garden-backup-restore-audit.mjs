import fs from 'node:fs';
import assert from 'node:assert/strict';

const source = fs.readFileSync('scripts/garden-backup-restore.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const serviceWorker = fs.readFileSync('service-worker.js', 'utf8');
const checks = [
  ['accept only versioned GROnote backup archives', source.includes("manifest?.format !== 'GROnote Garden Backup'") && source.includes('manifest.formatVersion !== 1')],
  ['restrict restore to the account that created the backup', source.includes('manifest.accountId !== userId')],
  ['validate ZIP headers, stored compression, CRC and central directory', source.includes('0x04034b50') && source.includes('0x02014b50') && source.includes('0x06054b50') && source.includes('crc32(data) !== expectedCrc')],
  ['reject unsafe archive paths, duplicate files and oversized archives', source.includes("path.includes('\\\\')") && source.includes("part !== '..'") && source.includes('MAX_ARCHIVE_BYTES = 500 * 1024 * 1024') && source.includes('entries.has(name)')],
  ['validate owner IDs and plant-to-journal-to-reminder relationships', source.includes('row.user_id !== userId') && source.includes('plantIds.has(row.plant_id)') && source.includes('logIds.has(row.log_id)')],
  ['require every referenced original photo to be present and listed', source.includes('referencedPhotos') && source.includes('photoPaths.has(path)') && source.includes('photoFiles.size !==')],
  ['preview duplicates and reject ID collisions with different records', source.includes('previewBackup') && source.includes('conflicts with a different plant') && source.includes('conflicts with a different plant. No records were changed.')],
  ['insert missing plant, journal and reminder rows without overwriting existing rows', source.includes("client.from(table).insert(batch)") && source.includes("preview.newPlants.map") && source.includes("preview.newLogs.map") && source.includes("preview.newReminders.map")],
  ['preserve current location values while adding missing backup locations', source.includes('function mergeLocations') && source.includes('...newMap, ...oldMap') && source.includes('...oldNames, ...newNames')],
  ['merge Personal Plant Library entries and varieties', source.includes('function mergeLibrary') && source.includes('found.varieties.push(variety)')],
  ['never overwrite a different existing photo object', source.includes('bytesEqual(currentBytes, bytes)') && source.includes('upsert: false')],
  ['use the current account email and clear stale delivery claims', source.includes('result.notification_email = email') && source.includes('result.delivery_claimed_at = null')],
  ['roll back newly inserted rows, location changes and uploaded photos on failure', source.includes('deleteInserted(client,') && source.includes('storage.from(BUCKET).remove(uploadedPaths)') && source.includes('restoreLocalSettings(localBefore)')],
  ['recheck the active account during restore', (source.match(/currentAccount\(userId, client\)/g) || []).length >= 8],
  ['load restore code from the app and offline app shell', html.includes('./scripts/garden-backup-restore.js?v=20261227-1') && serviceWorker.includes("'./scripts/garden-backup-restore.js?v=20261227-1'")],
  ['avoid privileged credentials and service-role access', !/service_role|serviceRole|publishableKey|supabaseKey/i.test(source)]
];
let failed = false;
for (const [label, passed] of checks) {
  console.log((passed ? 'PASS ' : 'FAIL ') + label);
  if (!passed) failed = true;
}
assert.equal(failed, false, 'Garden backup restore boundary audit failed.');
console.log('Garden backup restore boundary audit passed (' + checks.length + ' checks).');
