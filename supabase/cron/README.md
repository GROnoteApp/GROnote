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
