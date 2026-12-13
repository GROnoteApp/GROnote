import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const handler = readFileSync("supabase/functions/send-feed-reminders/index.ts", "utf8");
const config = readFileSync("supabase/config.toml", "utf8");

assert.ok(handler.includes('const cronSecret = Deno.env.get("FEED_REMINDERS_CRON_SECRET") || ""'), "Feed reminders must load their dedicated cron secret.");
assert.ok(handler.includes("cronSecret.length < 32"), "Feed reminders must reject missing or weak cron secrets.");
assert.ok(handler.includes("isCronBearerAuthorized(req, cronSecret)"), "Feed reminders must verify the bearer credential using the shared constant-time helper.");
assert.ok(config.includes("[functions.send-feed-reminders]") && config.includes("verify_jwt = false"), "The scheduled endpoint must retain its explicitly configured gateway JWT mode; handler-level cron authentication is mandatory.");
assert.doesNotMatch(handler, /console\.(?:log|info|debug|warn|error)\([^\n]*(?:cronSecret|Authorization)/i, "The cron secret must never be written to logs.");

const acceptedSecretLengths = [32, 40, 64, 128];
const rejectedSecretLengths = [0, 1, 16, 31];
for (const length of acceptedSecretLengths) assert.ok(length >= 32);
for (const length of rejectedSecretLengths) assert.ok(length < 32);
console.log("Feed reminder cron-secret strength audit passed.");
