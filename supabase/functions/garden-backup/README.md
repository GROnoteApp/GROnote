# Automatic Garden Backup

The scheduled `garden-backup` Edge Function writes a per-account snapshot to the private `garden-backups` Storage bucket.

- Schedule: daily at 03:45 UTC (Supabase pg_cron).
- Auth: server-side `FLORA_CRON_SECRET`, checked with the shared constant-time cron verifier.
- Contents: plants, journal entries, growing locations, feed reminders, Personal Plant Library metadata, and referenced original JPEG photographs.
- Integrity: SHA-256 verification of every uploaded object before the snapshot is marked complete.
- Retention: 7 daily, 4 weekly and 3 monthly restore points.
- Limits: 50 MB garden-data JSON, 500 photos and 200 MB of photos per account per snapshot; any limit or media error fails the snapshot rather than creating a partial success.
- Browser access: gardeners can read only their own backup status metadata; snapshot objects remain service-role-only.
- Account deletion: the administrator account deletion flow removes the backup bucket objects and run records before Auth deletion.

Device-only localStorage preferences are not included because they are not synced to the cloud. Manual ZIP export remains available in Settings.
