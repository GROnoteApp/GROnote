(() => {
    'use strict';

    const BACKUP_VERSION = 1;
    const PAGE_SIZE = 500;
    const MAX_ROWS_PER_TABLE = 50000;
    const BUCKET = 'journal-photos';
    const LOCAL_KEYS = [
        'flora_plant_locations', 'flora_plant_location_types',
        'flora_plant_location_details', 'flora_plant_location_details_visibility',
        'flora_location_header_weather_visible', 'flora_plant_location_setups',
        'flora_plant_location_postcodes', 'flora_plant_location_coordinates',
        'flora_plant_location_postcode_locks', 'flora_location_view_modes',
        'flora_location_inside_options', 'flora_location_equipment_names',
        'flora_personal_plant_library'
    ];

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

    function zipStore(files) {
        if (files.length > 65535) throw new Error('The garden backup contains too many files for this archive format.');
        const localParts = [];
        const centralParts = [];
        let offset = 0;
        const u16 = (v) => [v & 255, (v >>> 8) & 255];
        const u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
        const join = (parts) => {
            const size = parts.reduce((n, part) => n + part.length, 0);
            const result = new Uint8Array(size);
            let at = 0;
            for (const part of parts) { result.set(part, at); at += part.length; }
            return result;
        };

        for (const file of files) {
            const name = encoder.encode(file.name);
            const data = file.bytes instanceof Uint8Array ? file.bytes : encoder.encode(String(file.text ?? ''));
            if (name.length > 65535 || data.length > 0xffffffff || offset + data.length > 0xffffffff) {
                throw new Error('The garden backup is too large for this archive format. No backup was downloaded.');
            }
            const crc = crc32(data);
            const localHeader = new Uint8Array([
                ...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0),
                ...u16(0), ...u16(0), ...u32(crc), ...u32(data.length),
                ...u32(data.length), ...u16(name.length), ...u16(0)
            ]);
            localParts.push(localHeader, name, data);
            const centralHeader = new Uint8Array([
                ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800),
                ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(data.length),
                ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0),
                ...u16(0), ...u16(0), ...u32(0), ...u32(offset)
            ]);
            centralParts.push(centralHeader, name);
            offset += localHeader.length + name.length + data.length;
        }

        const central = join(centralParts);
        const end = new Uint8Array([
            ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length),
            ...u16(files.length), ...u32(central.length), ...u32(offset), ...u16(0)
        ]);
        return join([...localParts, central, end]);
    }

    function setStatus(message, isError = false) {
        const status = document.getElementById('gr-garden-backup-status');
        if (status) {
            status.textContent = message;
            status.style.color = isError ? '#a12b42' : '#526653';
        }
    }

    function accountIsStillCurrent(userId, client) {
        return typeof currentUser !== 'undefined' && currentUser?.id === userId &&
            typeof supabaseClient !== 'undefined' && supabaseClient === client;
    }

    async function readAllRows(client, table, userId) {
        const rows = [];
        for (let offset = 0; offset < MAX_ROWS_PER_TABLE; offset += PAGE_SIZE) {
            const { data, error } = await client.from(table).select('*')
                .eq('user_id', userId).range(offset, offset + PAGE_SIZE - 1);
            if (error) throw new Error('Could not export ' + table + ': ' + (error.message || 'database request failed'));
            const page = Array.isArray(data) ? data : [];
            rows.push(...page);
            if (page.length < PAGE_SIZE) return rows;
        }
        throw new Error('The ' + table + ' export exceeded the safety limit. No backup was downloaded.');
    }

    function collectPhotoPaths(plantsRows, logRows, userId) {
        const paths = new Set();
        const add = (value) => {
            if (typeof value !== 'string' || !value.trim()) return;
            const path = value.trim();
            const segments = path.split('/');
            if (path.startsWith('data:') || path.startsWith('blob:') || path.startsWith('http://') || path.startsWith('https://') ||
                segments[0] !== userId || segments.some(segment => !segment || segment === '.' || segment === '..')) {
                throw new Error('A garden photo reference is not a valid private account-owned storage path. No backup was downloaded.');
            }
            paths.add(path);
        };
        for (const plant of plantsRows) add(plant.custom_icon_path || plant.customIconPath);
        for (const log of logRows) {
            if (Array.isArray(log.photos)) log.photos.forEach(add);
        }
        return [...paths].sort();
    }

    function readSafeLocalSettings(userId) {
        const result = {};
        for (const key of LOCAL_KEYS) {
            try {
                const value = localStorage.getItem(key + '_' + userId);
                if (value !== null) result[key] = JSON.parse(value);
            } catch (_) {
                throw new Error('A saved garden setting could not be read (' + key + '). No backup was downloaded.');
            }
        }
        try {
            const raw = localStorage.getItem('flora_settings_' + userId);
            const settings = raw ? JSON.parse(raw) : {};
            result.profilePreferences = {
                scannerPreference: ['nfc', 'qr', 'none'].includes(settings.scannerPreference) ? settings.scannerPreference : 'nfc',
                rememberScannerPreference: settings.rememberScannerPreference !== false
            };
        } catch (_) {
            throw new Error('Your account preferences could not be read. No backup was downloaded.');
        }
        return result;
    }

    async function buildBackup() {
        const user = typeof currentUser !== 'undefined' ? currentUser : null;
        const client = typeof supabaseClient !== 'undefined' ? supabaseClient : null;
        if (!user?.id || !client) throw new Error('Sign in to GROnote before creating a garden backup.');

        const userId = user.id;
        const queue = typeof getFloraSyncQueue === 'function' ? getFloraSyncQueue() : {};
        if (queue?.dirty || queue?.profileDirty || queue?.plantLibraryDirty || queue?.locationsDirty) {
            throw new Error('Your latest changes are still waiting to sync. Connect to the internet, wait for Cloud Synced, then create the backup.');
        }
        if (!navigator.onLine) throw new Error('Connect to the internet before creating a complete garden backup.');

        setStatus('Collecting your garden records…');
        const [plantsRows, logsRows, locationsRows, remindersRows] = await Promise.all([
            readAllRows(client, 'plants', userId),
            readAllRows(client, 'plant_logs', userId),
            readAllRows(client, 'user_plant_locations', userId),
            readAllRows(client, 'feed_reminders', userId)
        ]);
        if (!accountIsStillCurrent(userId, client)) throw new Error('The signed-in account changed. Please sign in again and retry.');

        const localSettings = readSafeLocalSettings(userId);
        const metadata = user.user_metadata && typeof user.user_metadata === 'object' ? user.user_metadata : {};
        const personalPlantLibrary = Array.isArray(metadata.personal_plant_library) ? metadata.personal_plant_library : [];
        const photoPaths = collectPhotoPaths(plantsRows, logsRows, userId);
        const files = [];
        const photoManifest = [];

        setStatus('Adding ' + photoPaths.length + ' original journal photo(s)…');
        for (let index = 0; index < photoPaths.length; index++) {
            const path = photoPaths[index];
            if (!accountIsStillCurrent(userId, client)) throw new Error('The signed-in account changed during photo backup. No backup was downloaded.');
            const { data, error } = await client.storage.from(BUCKET).download(path);
            if (error || !data) throw new Error('A journal photo could not be downloaded (' + path.split('/').pop() + '). No backup was downloaded.');
            const bytes = new Uint8Array(await data.arrayBuffer());
            if (!bytes.length) throw new Error('A journal photo was empty. No backup was downloaded.');
            const safeName = path.split('/').map(part => encodeURIComponent(part)).join('/');
            files.push({ name: 'photos/' + safeName, bytes });
            photoManifest.push({ storagePath: path, archivePath: 'photos/' + safeName, size: bytes.length });
            setStatus('Adding original photos… ' + (index + 1) + ' of ' + photoPaths.length);
        }

        if (!accountIsStillCurrent(userId, client)) throw new Error('The signed-in account changed. No backup was downloaded.');
        const records = {
            plants: plantsRows,
            plant_logs: logsRows,
            user_plant_locations: locationsRows,
            feed_reminders: remindersRows,
            personal_plant_library: personalPlantLibrary,
            local_settings: localSettings
        };
        const manifest = {
            format: 'GROnote Garden Backup',
            formatVersion: BACKUP_VERSION,
            createdAt: new Date().toISOString(),
            accountId: userId,
            recordCounts: {
                plants: plantsRows.length, plant_logs: logsRows.length,
                user_plant_locations: locationsRows.length, feed_reminders: remindersRows.length,
                personal_plant_library: personalPlantLibrary.length, photos: photoManifest.length
            },
            photos: photoManifest,
            notes: [
                'This archive contains garden records and original private photo files.',
                'Temporary signed photo URLs, login credentials and Supabase keys are not included.',
                'Device-only display preferences may not be restored on another device.'
            ]
        };
        files.unshift(
            { name: 'manifest.json', text: JSON.stringify(manifest, null, 2) },
            { name: 'records/garden-data.json', text: JSON.stringify(records, null, 2) }
        );

        setStatus('Preparing your downloadable archive…');
        const zipBytes = zipStore(files);
        if (!accountIsStillCurrent(userId, client)) throw new Error('The signed-in account changed before the backup completed.');
        const blob = new Blob([zipBytes], { type: 'application/zip' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        const date = new Date().toISOString().slice(0, 10);
        link.href = url;
        link.download = 'GROnote-Garden-Backup-' + date + '.zip';
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
        setStatus('Backup created successfully. ' + plantsRows.length + ' plant(s), ' +
            logsRows.length + ' journal entry/entries, ' + photoManifest.length + ' original photo(s).');
    }

    let automaticBackupStatusRetries = 0;
    async function refreshAutomaticBackupStatus() {
        const status = document.getElementById('gr-garden-auto-backup-status');
        const button = document.getElementById('gr-garden-auto-backup-refresh');
        const client = typeof supabaseClient !== 'undefined' ? supabaseClient : null;
        const user = typeof currentUser !== 'undefined' ? currentUser : null;
        if (!status) return;
        if (!client || !user?.id) {
            status.textContent = 'Loading your signed-in account…';
            if (automaticBackupStatusRetries < 12) {
                automaticBackupStatusRetries += 1;
                window.setTimeout(refreshAutomaticBackupStatus, 1000);
            } else {
                status.textContent = 'Sign in to view your automatic backup status.';
            }
            return;
        }
        automaticBackupStatusRetries = 0;
        if (button) button.disabled = true;
        status.textContent = 'Checking your latest cloud backup…';
        try {
            const { data, error } = await client.from('garden_backup_runs')
                .select('created_at,completed_at,status,record_counts,photo_count,total_bytes,error_code')
                .eq('user_id', user.id)
                .order('created_at', { ascending: false })
                .limit(14);
            if (error) throw error;
            const runs = Array.isArray(data) ? data : [];
            const latest = runs.find(run => run.status === 'completed');
            const latestAttempt = runs[0];
            const kept = runs.filter(run => run.status === 'completed').length;
            if (!latest) {
                status.textContent = latestAttempt?.status === 'failed'
                    ? 'Your first backup did not complete. GROnote will try again overnight.'
                    : 'Automatic cloud backup is on. Your first backup is scheduled overnight at 03:45 UTC.';
            } else {
                const date = new Date(latest.completed_at || latest.created_at);
                const dateText = Number.isNaN(date.getTime()) ? 'date unavailable' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
                const counts = latest.record_counts && typeof latest.record_counts === 'object' ? latest.record_counts : {};
                const plantCount = Number.isFinite(Number(counts.plants)) ? Number(counts.plants) : 0;
                const photoCount = Number.isFinite(Number(latest.photo_count)) ? Number(latest.photo_count) : 0;
                status.textContent = 'Last successful backup: ' + dateText + '. Protected: ' + plantCount + ' plant(s) and ' + photoCount + ' original photo(s). ' + kept + ' recent restore point(s) retained.';
                if (latestAttempt?.status === 'failed' && latestAttempt.created_at > latest.created_at) {
                    status.textContent += ' The latest attempt did not complete; GROnote will retry overnight.';
                }
            }
        } catch (_) {
            status.textContent = 'Automatic backup is scheduled, but its latest status could not be checked. Please try refreshing.';
        } finally {
            if (button) button.disabled = false;
        }
    }

    function installBackupPanel() {
        // Garden backups belong to each gardener, not the administrator-only cloud settings.
        const settingsView = document.getElementById('view-settings');
        const adminSettings = document.getElementById('supabase-cloud-admin-settings');
        if (!settingsView || document.getElementById('gr-garden-backup-panel')) return;
        const panel = document.createElement('section');
        panel.id = 'gr-garden-backup-panel';
        panel.className = 'rounded-xl border border-[#d9ddcf] bg-white p-4 space-y-3';
        panel.innerHTML = '<div><h4 class="text-sm font-bold text-[#294b34]">Automatic Cloud Backup</h4>' +
            '<p class="mt-1 text-xs text-[#526653]">GROnote automatically saves a private copy of your cloud garden every night at 03:45 UTC. We retain 7 daily, 4 weekly and 3 monthly restore points, including original journal photographs.</p></div>' +
            '<div class="rounded-lg bg-[#F4F5EE] p-3 space-y-2">' +
            '<p id="gr-garden-auto-backup-status" class="text-xs text-[#526653]" role="status" aria-live="polite">Checking your latest cloud backup…</p>' +
            '<button id="gr-garden-auto-backup-refresh" type="button" class="rounded-lg border border-[#294b34] px-3 py-2 text-xs font-semibold text-[#294b34]">Refresh backup status</button></div>' +
            '<div class="border-t border-[#e1e1d5] pt-3 space-y-2"><h5 class="text-sm font-semibold text-[#294b34]">Manual backup</h5>' +
            '<p class="text-xs text-[#526653]">You can also keep a copy on your own device.</p>' +
            '<button id="gr-garden-backup-download" type="button" class="rounded-lg bg-[#294b34] px-4 py-2.5 text-sm font-semibold text-white">Download garden backup</button>' +
            '<p id="gr-garden-backup-status" class="text-xs text-[#526653]" role="status" aria-live="polite">A complete manual backup requires an online connection and all changes synced to the cloud.</p></div>';
        const insertionParent = adminSettings?.parentElement || settingsView;
        insertionParent.insertBefore(panel, adminSettings || insertionParent.firstChild);
        panel.querySelector('#gr-garden-auto-backup-refresh').addEventListener('click', refreshAutomaticBackupStatus);
        refreshAutomaticBackupStatus();
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) refreshAutomaticBackupStatus();
        });
        panel.querySelector('#gr-garden-backup-download').addEventListener('click', async (event) => {
            const button = event.currentTarget;
            button.disabled = true;
            button.textContent = 'Creating backup…';
            setStatus('Starting your backup…');
            try {
                await buildBackup();
            } catch (error) {
                setStatus(error?.message || 'The backup could not be completed. No archive was downloaded.', true);
            } finally {
                button.disabled = false;
                button.textContent = 'Download garden backup';
            }
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installBackupPanel, { once: true });
    else installBackupPanel();
    document.addEventListener('click', (event) => {
        if (event.target.closest('#supabase-cloud-admin-settings summary')) window.setTimeout(installBackupPanel, 0);
    });
})();