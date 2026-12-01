# Dedicated credentials for scheduled Edge Functions

These three jobs use unique random secrets stored in both Edge Function secrets and Supabase Vault. Secret values must never be committed or printed.

| Function | Edge Function secret | Vault secret |
|---|---|---|
| `send-feed-reminders` | `FEED_REMINDERS_CRON_SECRET` | `feed_reminders_cron_secret` |
| `govee-sensor-sampler` | `GOVEE_SAMPLER_CRON_SECRET` | `govee_sampler_cron_secret` |
| `weekly-govee-summary` | `GOVEE_SUMMARY_CRON_SECRET` | `govee_summary_cron_secret` |

## Deployment order

1. Deploy the three functions with gateway JWT verification disabled. The handlers check their dedicated cron secrets themselves. The sampler also validates every non-cron bearer token as a real Supabase user session and retains the sensor-owner account restriction.
   ```sh
   supabase functions deploy send-feed-reminders --no-verify-jwt
   supabase functions deploy govee-sensor-sampler --no-verify-jwt
   supabase functions deploy weekly-govee-summary --no-verify-jwt
   ```
2. Run `supabase/cron/dedicated-cron-secrets.sql` in the Supabase SQL Editor. It updates only the commands of the existing jobs with `cron.alter_job`; names and schedules remain unchanged.
3. Verify the commands reference the new Vault secret names without selecting decrypted values. Inspect cron run history and Edge Function logs after the next scheduled runs.

The service-role key remains server-side for privileged database access, but is no longer accepted as a request credential by these three functions. The weekly outdoor weather function is unchanged and continues using `FLORA_CRON_SECRET`.
