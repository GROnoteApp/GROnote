(() => {
    'use strict';

    let automaticBackupStatusRetries = 0;
    let restoreInProgress = false;

    function signedInContext() {
        return {
            client: typeof supabaseClient !== 'undefined' ? supabaseClient : null,
            user: typeof currentUser !== 'undefined' ? currentUser : null
        };
    }

    async function loadCloudSnapshots() {
        const select = document.getElementById('gr-garden-restore-snapshot');
        const restoreButton = document.getElementById('gr-garden-restore-button');
        const snapshotInfo = document.getElementById('gr-garden-restore-info');
        const { client, user } = signedInContext();
        if (!select || !restoreButton || !snapshotInfo) return;
        if (!client || !user?.id) {
            select.replaceChildren(new Option('Sign in to view snapshots', ''));
            select.disabled = true;
            restoreButton.disabled = true;
            snapshotInfo.textContent = 'Sign in to view your available cloud snapshots.';
            return;
        }

        select.disabled = true;
        restoreButton.disabled = true;
        snapshotInfo.textContent = 'Loading your retained cloud snapshots…';
        try {
            const { data, error } = await client.from('garden_backup_runs')
                .select('id,created_at,completed_at,record_counts,photo_count,total_bytes')
                .eq('user_id', user.id)
                .eq('status', 'completed')
                .order('created_at', { ascending: false })
                .limit(14);
            if (error) throw error;
            const snapshots = Array.isArray(data) ? data : [];
            select.replaceChildren();
            if (!snapshots.length) {
                select.add(new Option('No completed cloud snapshots available', ''));
                snapshotInfo.textContent = 'Your first cloud snapshot will appear here after the next successful nightly backup.';
                return;
            }

            for (const snapshot of snapshots) {
                const date = new Date(snapshot.completed_at || snapshot.created_at);
                const dateText = Number.isNaN(date.getTime())
                    ? 'Date unavailable'
                    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
                const counts = snapshot.record_counts && typeof snapshot.record_counts === 'object' ? snapshot.record_counts : {};
                const plants = Number.isFinite(Number(counts.plants)) ? Number(counts.plants) : 0;
                const photos = Number.isFinite(Number(snapshot.photo_count)) ? Number(snapshot.photo_count) : 0;
                const size = Number.isFinite(Number(snapshot.total_bytes))
                    ? (Number(snapshot.total_bytes) / (1024 * 1024)).toFixed(2) + ' MB'
                    : 'Size unavailable';
                const option = new Option(dateText + ' — ' + plants + ' plant(s), ' + photos + ' photo(s), ' + size, snapshot.id);
                select.add(option);
            }
            select.disabled = false;
            restoreButton.disabled = false;
            snapshotInfo.textContent = snapshots.length + ' completed cloud snapshot(s) available. Choose the date you want to restore.';
        } catch (_) {
            select.replaceChildren(new Option('Snapshots could not be loaded', ''));
            snapshotInfo.textContent = 'Your cloud snapshots could not be loaded. Please refresh the backup status and try again.';
        }
    }

    async function refreshAutomaticBackupStatus() {
        const status = document.getElementById('gr-garden-auto-backup-status');
        const button = document.getElementById('gr-garden-auto-backup-refresh');
        const { client, user } = signedInContext();
        if (!status) return;
        if (!client || !user?.id) {
            status.textContent = 'Loading your signed-in account…';
            if (automaticBackupStatusRetries < 12) {
                automaticBackupStatusRetries += 1;
                window.setTimeout(refreshAutomaticBackupStatus, 1000);
            } else {
                status.textContent = 'Sign in to view your automatic backup status.';
            }
            await loadCloudSnapshots();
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
                status.textContent = 'Last successful backup: ' + dateText + '. Protected: ' + plantCount + ' plant(s) and ' + photoCount + ' original photo(s). ' + kept + ' recent backup snapshot(s) retained.';
                if (latestAttempt?.status === 'failed' && latestAttempt.created_at > latest.created_at) {
                    status.textContent += ' The latest attempt did not complete; GROnote will retry overnight.';
                }
            }
        } catch (_) {
            status.textContent = 'Automatic backup is scheduled, but its latest status could not be checked. Please try refreshing.';
        } finally {
            if (button) button.disabled = false;
        }
        await loadCloudSnapshots();
    }

    async function restoreSelectedCloudSnapshot() {
        if (restoreInProgress) return;
        const select = document.getElementById('gr-garden-restore-snapshot');
        const restoreButton = document.getElementById('gr-garden-restore-button');
        const status = document.getElementById('gr-garden-restore-status');
        const { client, user } = signedInContext();
        const snapshotId = select?.value || '';
        if (!client || !user?.id || !snapshotId || !status) return;

        const confirmed = window.confirm(
            'Restore this cloud snapshot?\n\nThis replaces your current cloud-synchronised plants, journal entries, growing locations, feed reminders and Personal Plant Library with the selected snapshot. GROnote will first create a safety snapshot of your current garden. Device-only preferences are not changed. You can restore the safety snapshot later if needed.'
        );
        if (!confirmed) return;

        restoreInProgress = true;
        if (restoreButton) restoreButton.disabled = true;
        if (select) select.disabled = true;
        status.textContent = 'Creating a safety snapshot and restoring your selected garden… Please keep GROnote open.';
        try {
            const { data, error } = await client.functions.invoke('garden-restore', {
                body: { snapshot_id: snapshotId }
            });
            if (error || data?.status !== 'completed' || data?.restored !== true || data?.safetySnapshotCreated !== true) {
                throw new Error('restore_failed');
            }
            status.textContent = 'Your garden has been restored successfully. GROnote is refreshing your garden now…';
            window.setTimeout(() => window.location.reload(), 1200);
        } catch (_) {
            status.textContent = 'GROnote could not complete the restore. Your existing garden was protected. Please refresh the snapshot list and try again.';
            restoreInProgress = false;
            if (restoreButton) restoreButton.disabled = false;
            if (select) select.disabled = false;
            await loadCloudSnapshots();
        }
    }

    function installBackupPanel() {
        const settingsView = document.getElementById('view-settings');
        const adminSettings = document.getElementById('supabase-cloud-admin-settings');
        if (!settingsView || document.getElementById('gr-garden-backup-panel')) return;
        const panel = document.createElement('section');
        panel.id = 'gr-garden-backup-panel';
        panel.className = 'rounded-xl border border-[#d9ddcf] bg-white p-4 space-y-3';
        panel.innerHTML = '<div><h4 class="text-sm font-bold text-[#294b34]">Automatic Cloud Backup</h4>' +
            '<p class="mt-1 text-xs text-[#526653]">GROnote automatically saves a private copy of your cloud garden every night at 03:45 UTC. We retain 7 daily, 4 weekly and 3 monthly backup snapshots, including original journal photographs.</p></div>' +
            '<div class="rounded-lg bg-[#F4F5EE] p-3 space-y-2">' +
            '<p id="gr-garden-auto-backup-status" class="text-xs text-[#526653]" role="status" aria-live="polite">Checking your latest cloud backup…</p>' +
            '<button id="gr-garden-auto-backup-refresh" type="button" class="rounded-lg border border-[#294b34] px-3 py-2 text-xs font-semibold text-[#294b34]">Refresh backup status</button></div>' +
            '<div class="border-t border-[#e3e6dc] pt-3 space-y-2">' +
            '<h5 class="text-sm font-semibold text-[#294b34]">Restore an earlier cloud snapshot</h5>' +
            '<p class="text-xs text-[#526653]">Choose a previous backup to restore your cloud garden, including original journal photographs.</p>' +
            '<label for="gr-garden-restore-snapshot" class="block text-xs font-semibold text-[#526653]">Available snapshots</label>' +
            '<select id="gr-garden-restore-snapshot" class="w-full rounded-lg border border-[#d9ddcf] bg-white px-3 py-2 text-sm text-[#294b34]" disabled><option>Loading snapshots…</option></select>' +
            '<p id="gr-garden-restore-info" class="text-xs text-[#526653]" role="status">Loading your retained cloud snapshots…</p>' +
            '<p class="text-xs text-[#8a5b27]">Restoring replaces your current cloud-synchronised garden. A safety snapshot is created first. Device-only preferences are not included.</p>' +
            '<button id="gr-garden-restore-button" type="button" class="rounded-lg bg-[#294b34] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" disabled>Restore selected snapshot</button>' +
            '<p id="gr-garden-restore-status" class="text-xs text-[#526653]" role="status" aria-live="polite"></p></div>';
        const insertionParent = adminSettings?.parentElement || settingsView;
        insertionParent.insertBefore(panel, adminSettings || insertionParent.firstChild);
        panel.querySelector('#gr-garden-auto-backup-refresh').addEventListener('click', refreshAutomaticBackupStatus);
        panel.querySelector('#gr-garden-restore-button').addEventListener('click', restoreSelectedCloudSnapshot);
        refreshAutomaticBackupStatus();
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) refreshAutomaticBackupStatus();
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installBackupPanel, { once: true });
    else installBackupPanel();
    document.addEventListener('click', (event) => {
        if (event.target.closest('#supabase-cloud-admin-settings summary')) window.setTimeout(installBackupPanel, 0);
    });
})();
