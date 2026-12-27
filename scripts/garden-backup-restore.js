(() => {
    'use strict';

    const BUCKET = 'journal-photos';
    const MAX_ARCHIVE_BYTES = 500 * 1024 * 1024;
    const MAX_ARCHIVE_FILES = 10000;
    const MAX_JSON_BYTES = 100 * 1024 * 1024;
    const PAGE_SIZE = 500;
    let pendingRestore = null;
    let restoreBusy = false;

    const decoder = new TextDecoder('utf-8', { fatal: true });
    const encoder = new TextEncoder();
    const crcTable = (() => {
        const table = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
            table[n] = c >>> 0;
        }
        return table;
    })();

    function crc32(bytes) {
        let crc = 0xffffffff;
        for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
        return (crc ^ 0xffffffff) >>> 0;
    }

    function status(message, error = false) {
        const el = document.getElementById('gr-garden-restore-status');
        if (el) {
            el.textContent = message;
            el.style.color = error ? '#a12b42' : '#526653';
        }
    }

    function currentAccount(userId, client) {
        return typeof currentUser !== 'undefined' && currentUser?.id === userId &&
            typeof supabaseClient !== 'undefined' && supabaseClient === client;
    }

    function safeArchivePath(path) {
        if (typeof path !== 'string' || !path || path.startsWith('/') || path.includes('\\')) return false;
        const parts = path.split('/');
        return parts.every(part => part && part !== '.' && part !== '..');
    }

    function readStoredZip(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length < 22 || bytes.length > MAX_ARCHIVE_BYTES) {
            throw new Error('The selected archive is empty or exceeds the 500 MB restore limit.');
        }
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const entries = new Map();
        let offset = 0;

        while (offset + 4 <= bytes.length) {
            const signature = view.getUint32(offset, true);
            if (signature === 0x02014b50) break;
            if (signature !== 0x04034b50 || offset + 30 > bytes.length) {
                throw new Error('The backup archive has an invalid ZIP structure.');
            }
            const flags = view.getUint16(offset + 6, true);
            const method = view.getUint16(offset + 8, true);
            const expectedCrc = view.getUint32(offset + 14, true);
            const compressedSize = view.getUint32(offset + 18, true);
            const uncompressedSize = view.getUint32(offset + 22, true);
            const nameLength = view.getUint16(offset + 26, true);
            const extraLength = view.getUint16(offset + 28, true);
            if (flags !== 0x0800 || method !== 0 || compressedSize !== uncompressedSize ||
                uncompressedSize > MAX_ARCHIVE_BYTES || offset + 30 + nameLength + extraLength + compressedSize > bytes.length) {
                throw new Error('The backup uses unsupported compression, flags or file sizes.');
            }
            const nameStart = offset + 30;
            const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
            if (!safeArchivePath(name) || entries.has(name) || entries.size >= MAX_ARCHIVE_FILES) {
                throw new Error('The backup contains an unsafe or duplicate file path.');
            }
            const dataStart = nameStart + nameLength + extraLength;
            const data = bytes.slice(dataStart, dataStart + compressedSize);
            if (crc32(data) !== expectedCrc) throw new Error('A backup file failed its integrity check: ' + name);
            entries.set(name, data);
            offset = dataStart + compressedSize;
        }

        if (offset + 22 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) {
            throw new Error('The backup archive is missing its central directory.');
        }
        let centralOffset = offset;
        let centralCount = 0;
        while (centralOffset + 4 <= bytes.length && view.getUint32(centralOffset, true) === 0x02014b50) {
            if (centralOffset + 46 > bytes.length) throw new Error('The backup central directory is incomplete.');
            const nameLength = view.getUint16(centralOffset + 28, true);
            const extraLength = view.getUint16(centralOffset + 30, true);
            const commentLength = view.getUint16(centralOffset + 32, true);
            centralOffset += 46 + nameLength + extraLength + commentLength;
            centralCount++;
        }
        if (centralOffset + 22 > bytes.length || view.getUint32(centralOffset, true) !== 0x06054b50 ||
            view.getUint16(centralOffset + 8, true) !== entries.size ||
            view.getUint16(centralOffset + 10, true) !== entries.size ||
            centralOffset + 22 + view.getUint16(centralOffset + 20, true) !== bytes.length ||
            centralCount !== entries.size) {
            throw new Error('The backup archive directory is incomplete or inconsistent.');
        }
        return entries;
    }

    function parseJson(entries, path, maxBytes = MAX_JSON_BYTES) {
        const bytes = entries.get(path);
        if (!bytes || bytes.length > maxBytes) throw new Error('The backup is missing a required file or it is too large: ' + path);
        try { return JSON.parse(decoder.decode(bytes)); }
        catch (_) { throw new Error('The backup contains invalid JSON: ' + path); }
    }

    function assertUniqueIds(rows, label) {
        if (!Array.isArray(rows)) throw new Error('The backup ' + label + ' section is not a list.');
        const ids = new Set();
        for (const row of rows) {
            if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id || ids.has(row.id)) {
                throw new Error('The backup contains an invalid or duplicate ' + label + ' ID.');
            }
            ids.add(row.id);
        }
        return ids;
    }

    function validateBackup(entries, userId) {
        const allowed = new Set(['manifest.json', 'records/garden-data.json']);
        for (const name of entries.keys()) {
            if (name.startsWith('photos/')) allowed.add(name);
            else if (name !== 'manifest.json' && name !== 'records/garden-data.json') {
                throw new Error('The backup contains an unrecognised file: ' + name);
            }
        }
        if (entries.size !== allowed.size) throw new Error('The backup contains unexpected or missing archive files.');

        const manifest = parseJson(entries, 'manifest.json', 2 * 1024 * 1024);
        const records = parseJson(entries, 'records/garden-data.json');
        if (manifest?.format !== 'GROnote Garden Backup' || manifest.formatVersion !== 1) {
            throw new Error('This is not a supported GROnote Garden Backup archive.');
        }
        if (manifest.accountId !== userId) {
            throw new Error('This backup belongs to a different GROnote account. Sign in to the account that created it to restore it safely.');
        }
        if (!records || !Array.isArray(records.plants) || !Array.isArray(records.plant_logs) ||
            !Array.isArray(records.user_plant_locations) || records.user_plant_locations.length > 1 || !Array.isArray(records.feed_reminders) ||
            !Array.isArray(records.personal_plant_library) || !records.local_settings || typeof records.local_settings !== 'object') {
            throw new Error('The backup is missing one or more required garden data sections.');
        }

        const plantIds = assertUniqueIds(records.plants, 'plant');
        const logIds = assertUniqueIds(records.plant_logs, 'journal entry');
        assertUniqueIds(records.feed_reminders, 'feed reminder');
        for (const row of records.plants) {
            if (row.user_id !== userId || typeof row.name !== 'string' || !row.name.trim()) throw new Error('The backup contains a plant that does not belong to this account or has no name.');
        }
        for (const row of records.plant_logs) {
            if (row.user_id !== userId || typeof row.plant_id !== 'string' || !plantIds.has(row.plant_id)) {
                throw new Error('The backup contains a journal entry without its matching plant.');
            }
        }
        for (const row of records.user_plant_locations) {
            if (row.user_id !== userId || !row.locations || typeof row.locations !== 'object') {
                throw new Error('The backup contains invalid growing-location data.');
            }
        }
        for (const row of records.feed_reminders) {
            if (row.user_id !== userId || !plantIds.has(row.plant_id) || !logIds.has(row.log_id)) {
                throw new Error('The backup contains a feed reminder without its matching plant and journal entry.');
            }
        }
        for (const libraryItem of records.personal_plant_library) {
            if (!libraryItem || typeof libraryItem.name !== 'string' || !libraryItem.name.trim() ||
                (libraryItem.varieties !== undefined && !Array.isArray(libraryItem.varieties))) {
                throw new Error('The backup contains an invalid Personal Plant Library entry.');
            }
        }

        const photoPaths = new Set();
        const photoFiles = new Set();
        if (!Array.isArray(manifest.photos)) throw new Error('The backup photo manifest is invalid.');
        for (const photo of manifest.photos) {
            if (!photo || typeof photo.storagePath !== 'string' || typeof photo.archivePath !== 'string' ||
                !photo.storagePath.startsWith(userId + '/') || !safeArchivePath(photo.storagePath) ||
                !photo.archivePath.startsWith('photos/') || !safeArchivePath(photo.archivePath) ||
                photoPaths.has(photo.storagePath) || photoFiles.has(photo.archivePath)) {
                throw new Error('The backup contains an unsafe or duplicate photo reference.');
            }
            const file = entries.get(photo.archivePath);
            if (!file || file.length !== photo.size || !file.length) throw new Error('A photo file is missing or has an unexpected size.');
            photoPaths.add(photo.storagePath);
            photoFiles.add(photo.archivePath);
        }
        const referencedPhotos = new Set();
        for (const plant of records.plants) if (plant.custom_icon_path) referencedPhotos.add(plant.custom_icon_path);
        for (const log of records.plant_logs) {
            if (Array.isArray(log.photos)) log.photos.forEach(path => referencedPhotos.add(path));
            else throw new Error('A journal entry has invalid photo metadata.');
        }
        for (const path of referencedPhotos) {
            if (typeof path !== 'string' || !photoPaths.has(path)) throw new Error('The backup is missing an original photo used by a plant or journal entry.');
        }
        if (photoFiles.size !== [...entries.keys()].filter(name => name.startsWith('photos/')).length) {
            throw new Error('The backup contains unlisted photo files.');
        }
        return { manifest, records, entries };
    }

    async function readAll(client, table, userId, columns = '*') {
        const rows = [];
        for (let offset = 0; offset < 50000; offset += PAGE_SIZE) {
            const { data, error } = await client.from(table).select(columns)
                .eq('user_id', userId).range(offset, offset + PAGE_SIZE - 1);
            if (error) throw new Error('Could not check existing ' + table + ' records: ' + error.message);
            const page = Array.isArray(data) ? data : [];
            rows.push(...page);
            if (page.length < PAGE_SIZE) return rows;
        }
        throw new Error('Existing ' + table + ' records exceeded the restore safety limit.');
    }

    function mergeLocations(current, incoming) {
        const oldValue = Array.isArray(current) ? { names: current } : (current && typeof current === 'object' ? current : {});
        const newValue = Array.isArray(incoming) ? { names: incoming } : incoming;
        const merged = { ...oldValue };
        const oldNames = Array.isArray(oldValue.names) ? oldValue.names : [];
        const newNames = Array.isArray(newValue.names) ? newValue.names : [];
        merged.names = [...new Set([...oldNames, ...newNames])];
        const mapKeys = ['types', 'details', 'detailsVisibility', 'equipment', 'equipmentNames', 'setups', 'postcodes', 'coordinates', 'postcodeLocks'];
        for (const key of mapKeys) {
            const oldMap = oldValue[key] && typeof oldValue[key] === 'object' ? oldValue[key] : {};
            const newMap = newValue[key] && typeof newValue[key] === 'object' ? newValue[key] : {};
            merged[key] = { ...newMap, ...oldMap };
        }
        return merged;
    }

    function mergeLibrary(existing, imported) {
        const result = Array.isArray(existing) ? existing.filter(item => item && typeof item.name === 'string').map(item => ({ ...item, varieties: Array.isArray(item.varieties) ? [...item.varieties] : [] })) : [];
        const byName = new Map(result.map(item => [String(item.name || '').trim().toLocaleLowerCase(), item]));
        for (const incoming of imported) {
            const key = String(incoming.name).trim().toLocaleLowerCase();
            const found = byName.get(key);
            if (!found) {
                const copy = { ...incoming, varieties: Array.isArray(incoming.varieties) ? [...incoming.varieties] : [] };
                result.push(copy);
                byName.set(key, copy);
                continue;
            }
            const varieties = new Set(found.varieties.map(value => String(value).toLocaleLowerCase()));
            for (const variety of incoming.varieties || []) {
                if (!varieties.has(String(variety).toLocaleLowerCase())) {
                    found.varieties.push(variety);
                    varieties.add(String(variety).toLocaleLowerCase());
                }
            }
        }
        return result;
    }

    function mergeLocalSettings(userId, imported, mergedLibrary) {
        const keys = [
            'flora_plant_locations', 'flora_plant_location_types', 'flora_plant_location_details',
            'flora_plant_location_details_visibility', 'flora_location_header_weather_visible',
            'flora_plant_location_setups', 'flora_plant_location_postcodes', 'flora_plant_location_coordinates',
            'flora_plant_location_postcode_locks', 'flora_location_view_modes',
            'flora_location_inside_options', 'flora_location_equipment_names'
        ];
        const before = new Map();
        try {
        for (const key of keys) {
            const storageKey = key + '_' + userId;
            const currentRaw = localStorage.getItem(storageKey);
            before.set(storageKey, currentRaw);
            if (!(key in imported)) continue;
            let incoming = imported[key];
            if (currentRaw === null) {
                localStorage.setItem(storageKey, JSON.stringify(incoming));
                continue;
            }
            let current;
            try { current = JSON.parse(currentRaw); } catch (_) { current = null; }
            if (key === 'flora_plant_locations') {
                const values = [...new Set([...(Array.isArray(current) ? current : []), ...(Array.isArray(incoming) ? incoming : [])])];
                localStorage.setItem(storageKey, JSON.stringify(values));
            } else if (key === 'flora_location_header_weather_visible') {
                // Keep the current device's explicit preference.
                continue;
            } else if (current && typeof current === 'object' && incoming && typeof incoming === 'object' && !Array.isArray(current) && !Array.isArray(incoming)) {
                localStorage.setItem(storageKey, JSON.stringify({ ...incoming, ...current }));
            }
        }
        const libraryKey = 'flora_personal_plant_library_' + userId;
        before.set(libraryKey, localStorage.getItem(libraryKey));
        localStorage.setItem(libraryKey, JSON.stringify(mergedLibrary));
        return before;
        } catch (error) {
            try { restoreLocalSettings(before); } catch (_) { /* Best-effort restoration of device-local values. */ }
            throw error;
        }
    }

    function restoreLocalSettings(before) {
        for (const [key, value] of before) {
            if (value === null) localStorage.removeItem(key);
            else localStorage.setItem(key, value);
        }
    }

    function toAllowedPlant(row, userId) {
        const columns = [
            'id', 'name', 'variety', 'icon_key', 'hex', 'date', 'medium', 'notes', 'created_at',
            'location', 'quantity', 'quantity_type', 'remaining_seeds', 'remaining_cuttings',
            'nfc_tag_linked', 'qr_code_value', 'multisow', 'multisow_pots',
            'multisow_container_type', 'seeds_per_pot', 'custom_icon_path', 'setup',
            'heated_propagator_temperature_c', 'archived_at'
        ];
        const result = {};
        for (const key of columns) if (row[key] !== undefined) result[key] = row[key];
        result.user_id = userId;
        return result;
    }

    function toAllowedLog(row, userId) {
        const columns = ['id', 'plant_id', 'date', 'type', 'text', 'created_at', 'photos',
            'feed_reminder_date', 'feed_reminder_mode', 'feed_reminder_interval', 'feed_reminder_unit'];
        const result = {};
        for (const key of columns) if (row[key] !== undefined) result[key] = row[key];
        result.user_id = userId;
        result.photos = Array.isArray(result.photos) ? result.photos : [];
        return result;
    }

    function toAllowedReminder(row, userId, email) {
        const columns = ['id', 'plant_id', 'log_id', 'plant_name', 'feed_details', 'scheduled_at',
            'sent_at', 'created_at', 'scheduled_date', 'repeat_interval', 'repeat_unit'];
        const result = {};
        for (const key of columns) if (row[key] !== undefined) result[key] = row[key];
        result.user_id = userId;
        result.notification_email = email;
        // Never revive a stale in-flight delivery claim from an old archive.
        result.delivery_claimed_at = null;
        return result;
    }

    async function insertBatches(client, table, rows, insertedIds, userId) {
        for (let offset = 0; offset < rows.length; offset += 100) {
            const batch = rows.slice(offset, offset + 100);
            if (!batch.length) continue;
            const { error } = await client.from(table).insert(batch);
            if (error) throw new Error('Could not restore ' + table + ': ' + error.message);
            if (table === 'plants' || table === 'plant_logs' || table === 'feed_reminders') {
                insertedIds.push(...batch.map(row => row.id));
            }
            if (!currentAccount(userId, client)) throw new Error('The signed-in account changed during restore.');
        }
    }

    async function deleteInserted(client, table, ids, userId) {
        if (!ids.length) return;
        const { error } = await client.from(table).delete().in('id', ids).eq('user_id', userId);
        if (error) throw error;
    }

    function bytesEqual(left, right) {
        if (left.length !== right.length) return false;
        for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
        return true;
    }

    async function uploadPhotos(client, backup, userId, uploadedPaths) {
        for (const photo of backup.manifest.photos) {
            if (!currentAccount(userId, client)) throw new Error('The signed-in account changed during photo restore.');
            const bytes = backup.entries.get(photo.archivePath);
            const { data: existing, error: readError } = await client.storage.from(BUCKET).download(photo.storagePath);
            if (!currentAccount(userId, client)) throw new Error('The signed-in account changed during photo restore.');
            if (!readError && existing) {
                const currentBytes = new Uint8Array(await existing.arrayBuffer());
                if (!currentAccount(userId, client)) throw new Error('The signed-in account changed during photo restore.');
                if (!bytesEqual(currentBytes, bytes)) {
                    throw new Error('A photo already exists at the backup path but its contents differ. No existing photo was replaced.');
                }
                continue;
            }
            if (readError && !/not found|object not found/i.test(String(readError.message || ''))) {
                throw new Error('Could not check an existing journal photo: ' + (readError.message || 'Storage request failed'));
            }
            const { error: uploadError } = await client.storage.from(BUCKET).upload(
                photo.storagePath, new Blob([bytes], { type: 'image/jpeg' }),
                { contentType: 'image/jpeg', upsert: false }
            );
            if (uploadError) throw new Error('Could not restore a journal photo: ' + (uploadError.message || 'Storage upload failed'));
            if (!currentAccount(userId, client)) throw new Error('The signed-in account changed during photo restore.');
            uploadedPaths.push(photo.storagePath);
            if (!currentAccount(userId, client)) throw new Error('The signed-in account changed during photo restore.');
        }
    }

    async function previewBackup(backup, userId, client) {
        const [plants, logs, reminders, locationRows] = await Promise.all([
            readAll(client, 'plants', userId, 'id, name'),
            readAll(client, 'plant_logs', userId, 'id, plant_id'),
            readAll(client, 'feed_reminders', userId, 'id, log_id'),
            readAll(client, 'user_plant_locations', userId, 'user_id, locations')
        ]);
        if (!currentAccount(userId, client)) throw new Error('The signed-in account changed while checking the backup.');
        const plantById = new Map(plants.map(row => [row.id, row]));
        const logById = new Map(logs.map(row => [row.id, row]));
        const reminderById = new Map(reminders.map(row => [row.id, row]));
        const plantIds = new Set(plantById.keys());
        const logIds = new Set(logById.keys());
        const reminderLogIds = new Set(reminders.map(row => row.log_id));
        for (const row of backup.records.plants) {
            const existing = plantById.get(row.id);
            if (existing && String(existing.name || '') !== String(row.name || '')) throw new Error('A plant ID in this backup conflicts with a different plant already in your garden. No records were changed.');
        }
        for (const row of backup.records.plant_logs) {
            const existing = logById.get(row.id);
            if (existing && String(existing.plant_id || '') !== String(row.plant_id || '')) throw new Error('A journal-entry ID in this backup conflicts with a different plant. No records were changed.');
        }
        for (const row of backup.records.feed_reminders) {
            const existing = reminderById.get(row.id);
            if (existing && String(existing.log_id || '') !== String(row.log_id || '')) throw new Error('A feed-reminder ID in this backup conflicts with a different journal entry. No records were changed.');
        }
        const newPlants = backup.records.plants.filter(row => !plantIds.has(row.id));
        const newLogs = backup.records.plant_logs.filter(row => !logIds.has(row.id));
        const newReminders = backup.records.feed_reminders.filter(row => !reminderLogIds.has(row.log_id) && !reminderById.has(row.id));
        const availablePlantIds = new Set([...plantIds, ...backup.records.plants.map(row => row.id)]);
        for (const log of newLogs) if (!availablePlantIds.has(log.plant_id)) throw new Error('A journal entry refers to a plant that is not available in the existing garden or backup.');
        const availableLogIds = new Set([...logIds, ...backup.records.plant_logs.map(row => row.id)]);
        for (const reminder of newReminders) if (!availableLogIds.has(reminder.log_id)) throw new Error('A feed reminder refers to a journal entry that is not available.');
        return {
            newPlants, newLogs, newReminders,
            existingPlants: backup.records.plants.length - newPlants.length,
            existingLogs: backup.records.plant_logs.length - newLogs.length,
            existingReminders: backup.records.feed_reminders.length - newReminders.length,
            hasLocations: backup.records.user_plant_locations.length > 0,
            currentLocation: locationRows[0] || null
        };
    }

    async function mergeBackup(backup, preview, userId, client) {
        if (!currentAccount(userId, client)) throw new Error('The signed-in account changed. Sign in again and retry.');
        const queue = typeof getFloraSyncQueue === 'function' ? getFloraSyncQueue() : {};
        if (queue?.dirty || queue?.profileDirty || queue?.plantLibraryDirty || queue?.locationsDirty) {
            throw new Error('Sync your current garden changes before restoring a backup.');
        }
        const insertedPlants = [];
        const insertedLogs = [];
        const insertedReminders = [];
        const uploadedPaths = [];
        let previousLocation = preview.currentLocation;
        let locationChanged = false;
        let previousLibrary = Array.isArray(currentUser?.user_metadata?.personal_plant_library)
            ? currentUser.user_metadata.personal_plant_library : [];
        let libraryChanged = false;
        let localBefore = null;

        try {
            if (preview.newReminders.length && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(currentUser?.email || '').trim())) {
                throw new Error('Your account needs a valid email address before feed reminders can be restored. No garden records were changed.');
            }
            status('Restoring original photos…');
            await uploadPhotos(client, backup, userId, uploadedPaths);
            if (!currentAccount(userId, client)) throw new Error('The signed-in account changed during restore.');

            status('Adding missing plants…');
            const plantRows = preview.newPlants.map(row => toAllowedPlant(row, userId));
            await insertBatches(client, 'plants', plantRows, insertedPlants, userId);
            if (!currentAccount(userId, client)) throw new Error('The signed-in account changed during restore.');

            status('Adding missing journal entries…');
            const logRows = preview.newLogs.map(row => toAllowedLog(row, userId));
            await insertBatches(client, 'plant_logs', logRows, insertedLogs, userId);
            if (!currentAccount(userId, client)) throw new Error('The signed-in account changed during restore.');

            status('Restoring feed reminders…');
            const email = String(currentUser?.email || '').trim().toLowerCase();
            const reminderRows = preview.newReminders.map(row => toAllowedReminder(row, userId, email));
            await insertBatches(client, 'feed_reminders', reminderRows, insertedReminders, userId);
            if (!currentAccount(userId, client)) throw new Error('The signed-in account changed during restore.');

            if (backup.records.user_plant_locations.length) {
                status('Merging growing locations…');
                const incoming = backup.records.user_plant_locations[0];
                const merged = mergeLocations(previousLocation?.locations, incoming.locations);
                const { error } = await client.from('user_plant_locations').upsert({
                    user_id: userId, locations: merged, updated_at: new Date().toISOString()
                }, { onConflict: 'user_id' });
                if (error) throw new Error('Could not restore growing locations: ' + error.message);
                if (!currentAccount(userId, client)) throw new Error('The signed-in account changed during restore.');
                locationChanged = true;
            }

            const mergedLibrary = mergeLibrary(previousLibrary, backup.records.personal_plant_library);
            if (JSON.stringify(mergedLibrary) !== JSON.stringify(previousLibrary)) {
                status('Merging your Personal Plant Library…');
                const { data, error } = await client.auth.updateUser({ data: { personal_plant_library: mergedLibrary } });
                if (error) throw new Error('Could not restore the Personal Plant Library: ' + error.message);
                if (!currentAccount(userId, client)) throw new Error('The signed-in account changed during restore.');
                currentUser = data.user || currentUser;
                libraryChanged = true;
            }

            localBefore = mergeLocalSettings(userId, backup.records.local_settings, mergedLibrary);
            if (!currentAccount(userId, client)) throw new Error('The signed-in account changed during restore.');
        } catch (error) {
            const rollbackErrors = [];
            try { await deleteInserted(client, 'feed_reminders', insertedReminders, userId); } catch (rollbackError) { rollbackErrors.push(rollbackError.message); }
            try { await deleteInserted(client, 'plant_logs', insertedLogs, userId); } catch (rollbackError) { rollbackErrors.push(rollbackError.message); }
            try { await deleteInserted(client, 'plants', insertedPlants, userId); } catch (rollbackError) { rollbackErrors.push(rollbackError.message); }
            if (locationChanged) {
                try {
                    if (previousLocation) {
                        const { error } = await client.from('user_plant_locations').upsert(previousLocation, { onConflict: 'user_id' });
                        if (error) throw error;
                    } else {
                        const { error } = await client.from('user_plant_locations').delete().eq('user_id', userId);
                        if (error) throw error;
                    }
                } catch (rollbackError) { rollbackErrors.push(rollbackError.message); }
            }
            if (libraryChanged) {
                try {
                    const { error } = await client.auth.updateUser({ data: { personal_plant_library: previousLibrary } });
                    if (error) throw error;
                } catch (rollbackError) { rollbackErrors.push(rollbackError.message); }
            }
            try { if (localBefore) restoreLocalSettings(localBefore); } catch (rollbackError) { rollbackErrors.push(rollbackError.message); }
            try {
                if (uploadedPaths.length) {
                    const { error } = await client.storage.from(BUCKET).remove(uploadedPaths);
                    if (error) throw error;
                }
            } catch (rollbackError) { rollbackErrors.push(rollbackError.message); }
            if (rollbackErrors.length) throw new Error((error.message || 'Restore failed.') + ' Some rollback steps also failed; check your garden before retrying.');
            throw error;
        }

        try {
            await fetchPlantsFromCloudOrLocal();
            await fetchPlantLocationsFromCloudOrLocal();
            renderPlantLocationControls();
            renderPlants();
            renderMyPlantLibrary();
            if (typeof setupAutocomplete === 'function') setupAutocomplete();
            updateSyncBadge('cloud', 'Cloud Synced');
        } catch (_) {
            // The cloud write is complete; a refresh failure must not report the restore as failed.
        }
        return {
            plants: insertedPlants.length, logs: insertedLogs.length,
            reminders: insertedReminders.length, photos: uploadedPaths.length
        };
    }

    function installRestoreControls() {
        const panel = document.getElementById('gr-garden-backup-panel');
        if (!panel || document.getElementById('gr-garden-restore-controls')) return;
        const controls = document.createElement('div');
        controls.id = 'gr-garden-restore-controls';
        controls.className = 'border-t border-[#d9ddcf] pt-3 space-y-3';
        controls.innerHTML = '<div><h5 class="text-sm font-bold text-[#294b34]">Restore a garden backup</h5>' +
            '<p class="mt-1 text-xs text-[#526653]">Review a GROnote backup and safely merge missing records. Existing plants, entries, reminders and location settings are not overwritten or deleted. Restore is limited to the account that created the backup.</p></div>' +
            '<input id="gr-garden-restore-file" type="file" accept=".zip,application/zip" class="block w-full text-xs text-[#526653]">' +
            '<button id="gr-garden-restore-review" type="button" class="rounded-lg border border-[#294b34] px-4 py-2 text-sm font-semibold text-[#294b34]">Review backup</button>' +
            '<div id="gr-garden-restore-preview" class="hidden rounded-lg bg-[#f4f5ee] p-3 text-xs text-[#294b34]" aria-live="polite"></div>' +
            '<button id="gr-garden-restore-merge" type="button" disabled class="hidden rounded-lg bg-[#294b34] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Merge backup into my garden</button>' +
            '<p id="gr-garden-restore-status" class="text-xs text-[#526653]" role="status" aria-live="polite">Choose a backup archive to review its contents before restoring.</p>';
        panel.appendChild(controls);

        const fileInput = controls.querySelector('#gr-garden-restore-file');
        const reviewButton = controls.querySelector('#gr-garden-restore-review');
        const mergeButton = controls.querySelector('#gr-garden-restore-merge');
        const previewEl = controls.querySelector('#gr-garden-restore-preview');

        fileInput.addEventListener('change', () => {
            pendingRestore = null;
            previewEl.classList.add('hidden');
            mergeButton.classList.add('hidden');
            mergeButton.disabled = true;
            status('Select Review backup to validate the archive.');
        });

        reviewButton.addEventListener('click', async () => {
            const file = fileInput.files?.[0];
            const user = typeof currentUser !== 'undefined' ? currentUser : null;
            const client = typeof supabaseClient !== 'undefined' ? supabaseClient : null;
            if (!file) { status('Choose a GROnote backup ZIP file first.', true); return; }
            if (!user?.id || !client) { status('Sign in before reviewing a backup.', true); return; }
            if (file.size > MAX_ARCHIVE_BYTES) { status('The selected archive exceeds the 500 MB restore limit.', true); return; }
            reviewButton.disabled = true;
            mergeButton.disabled = true;
            status('Checking archive integrity and account ownership…');
            try {
                const bytes = new Uint8Array(await file.arrayBuffer());
                const entries = readStoredZip(bytes);
                const backup = validateBackup(entries, user.id);
                status('Checking which records already exist…');
                const preview = await previewBackup(backup, user.id, client);
                if (!currentAccount(user.id, client)) throw new Error('The signed-in account changed while reviewing the backup.');
                pendingRestore = { backup, preview, userId: user.id, client };
                const photoCount = backup.manifest.photos.length;
                previewEl.textContent =
                    'New plants: ' + preview.newPlants.length + ' · Existing plants to keep: ' + preview.existingPlants +
                    ' · New journal entries: ' + preview.newLogs.length + ' · Existing entries to keep: ' + preview.existingLogs +
                    ' · New feed reminders: ' + preview.newReminders.length + ' · Existing reminders to keep: ' + preview.existingReminders +
                    ' · Original photos checked: ' + photoCount +
                    (preview.hasLocations ? ' · Growing locations will be merged' : '') +
                    '. Existing records will not be overwritten.';
                previewEl.classList.remove('hidden');
                mergeButton.classList.remove('hidden');
                mergeButton.disabled = false;
                status('Backup validated. Review the counts, then choose Merge backup into my garden.');
            } catch (error) {
                pendingRestore = null;
                status(error?.message || 'The backup could not be validated.', true);
            } finally {
                reviewButton.disabled = false;
            }
        });

        mergeButton.addEventListener('click', async () => {
            if (!pendingRestore || restoreBusy) return;
            restoreBusy = true;
            mergeButton.disabled = true;
            reviewButton.disabled = true;
            fileInput.disabled = true;
            try {
                const result = await mergeBackup(
                    pendingRestore.backup, pendingRestore.preview,
                    pendingRestore.userId, pendingRestore.client
                );
                pendingRestore = null;
                mergeButton.classList.add('hidden');
                previewEl.textContent = 'Restore complete. Added ' + result.plants + ' plant(s), ' +
                    result.logs + ' journal entry/entries, ' + result.reminders + ' feed reminder(s), and ' +
                    result.photos + ' original photo(s). Existing records were preserved.';
                status('Your garden backup has been merged successfully.');
            } catch (error) {
                status(error?.message || 'The restore could not be completed.', true);
            } finally {
                restoreBusy = false;
                mergeButton.disabled = !pendingRestore;
                reviewButton.disabled = false;
                fileInput.disabled = false;
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', installRestoreControls, { once: true });
    } else {
        installRestoreControls();
    }
    document.addEventListener('click', event => {
        if (event.target.closest('#supabase-cloud-admin-settings summary')) window.setTimeout(installRestoreControls, 0);
    });
})();