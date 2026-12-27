(() => {
    'use strict';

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
            '<button id="gr-garden-auto-backup-refresh" type="button" class="rounded-lg border border-[#294b34] px-3 py-2 text-xs font-semibold text-[#294b34]">Refresh backup status</button></div>';
        const insertionParent = adminSettings?.parentElement || settingsView;
        insertionParent.insertBefore(panel, adminSettings || insertionParent.firstChild);
        panel.querySelector('#gr-garden-auto-backup-refresh').addEventListener('click', refreshAutomaticBackupStatus);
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
