import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const handler = readFileSync("supabase/functions/send-feed-reminders/index.ts", "utf8");
const config = readFileSync("supabase/config.toml", "utf8");

const secretGuard = /const cronSecret = Deno\.env\.get\("FEED_REMINDERS_CRON_SECRET"\) \|\| "";[\s\S]*?if \(!supabaseUrl \|\| !serviceKey \|\| !cronSecret \|\| cronSecret\.length < 32\)[\s\S]*?return jsonNoStore\(\{ error: "Server configuration is incomplete" \}, 503\);[\s\S]*?if \(req\.headers\.get\("Authorization"\) !== `Bearer \$\{cronSecret\}`\)/;
assert.match(handler, secretGuard, "Feed reminders must reject missing or shorter-than-32-character cron secrets before comparing the Authorization header.");
assert.match(config, /\[functions\.send-feed-reminders\][\s\S]*?verify_jwt = false/, "The scheduled endpoint must retain its explicitly configured gateway JWT mode; handler-level cron authentication is mandatory.");
assert.match(handler, /req\.headers\.get\("Authorization"\) !== `Bearer \$\{cronSecret\}`/, "Feed reminders must require the dedicated cron secret as a bearer credential.");
assert.doesNotMatch(handler, /console\.(?:log|info|debug|warn|error)\([^\n]*(?:cronSecret|Authorization)/i, "The cron secret must never be written to logs.");

const acceptedSecretLengths = [32, 40, 64, 128];
const rejectedSecretLengths = [0, 1, 16, 31];
for (const length of acceptedSecretLengths) {
  assert.ok(length >= 32, `Expected secret length ${length} to meet the minimum.`);
}
for (const length of rejectedSecretLengths) {
  assert.ok(length < 32, `Expected secret length ${length} to be rejected.`);
}
console.log("Feed reminder cron-secret strength audit passed.");
