# Dedicated credentials for scheduled Edge Functions

The feed-reminder job uses a unique random secret stored in both Edge Function secrets and Supabase Vault. Secret values must never be committed or printed.

| Function | Edge Function secret | Vault secret |
|---|---|---|
| `send-feed-reminders` | `FEED_REMINDERS_CRON_SECRET` | `feed_reminders_cron_secret` |

## Deployment order

1. Deploy the feed-reminder function with gateway JWT verification disabled. Its handler checks the dedicated cron secret itself.
   ```sh
   supabase functions deploy send-feed-reminders --no-verify-jwt
   ```
2. Run `supabase/cron/dedicated-cron-secrets.sql` in the Supabase SQL Editor. It updates only the existing job command with `cron.alter_job`; the job name and schedule remain unchanged.
3. Verify the command references the Vault secret name without selecting the decrypted value. Inspect cron run history and Edge Function logs after the next scheduled run.

The service-role key remains server-side for privileged database access. The weekly outdoor weather function is unchanged and continues using `FLORA_CRON_SECRET`.


## Automatic GROnote garden backups

The `garden-backup` Edge Function creates a private, verified snapshot for every Auth account once per day at 03:45 UTC. It uses the existing `FLORA_CRON_SECRET` Edge Function secret and the matching `flora_cron_secret` Vault entry; no secret values are stored in source control. The private `garden-backups` bucket is separate from `journal-photos`.

Each snapshot contains the account's plants, journal entries, growing locations, feed reminders, Personal Plant Library and every original photo referenced by plant or journal records. Device-only browser preferences are not included because they are not cloud-synced. Data and media are SHA-256 verified before a snapshot is marked complete.

Retention keeps the newest 7 daily snapshots, the newest snapshot from each of the 4 most recent weeks, and the newest snapshot from each of the 3 most recent months. The app displays the latest successful backup in Settings. Account deletion removes the backup objects and metadata before deleting the Auth user.

The scheduled handler is gateway-JWT-disabled by design; it rejects browser-originated requests and requires the shared constant-time cron bearer verifier. Do not expose the cron secret or service-role key to browser code.
