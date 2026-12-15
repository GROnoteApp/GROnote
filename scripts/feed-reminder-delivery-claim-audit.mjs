import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const handler = readFileSync("supabase/functions/send-feed-reminders/index.ts", "utf8");
const migration = readFileSync("supabase/migrations/20261215180000_claim_feed_reminder_deliveries.sql", "utf8");

assert.match(migration, /add column if not exists delivery_claimed_at timestamptz/i,
  "Feed reminders must persist an atomic delivery lease timestamp.");
assert.match(handler, /const staleClaimBefore = new Date\(Date\.now\(\) - 5 \* 60 \* 1000\)/,
  "Delivery claims must expire so interrupted invocations can recover.");
assert.match(handler, /\.update\(\{ delivery_claimed_at: claimTime \}\)[\s\S]*?\.eq\("id", reminder\.id\)\.is\("sent_at", null\)[\s\S]*?\.or\("delivery_claimed_at\.is\.null,delivery_claimed_at\.lt\." \+ staleClaimBefore\)[\s\S]*?\.select\("id"\)\.maybeSingle\(\)/,
  "Only one overlapping cron invocation may atomically claim an unsent or expired occurrence.");
const claim = handler.indexOf("const { data: claimedReminder");
const send = handler.indexOf('const response = await fetch("https://api.resend.com/emails"');
assert.ok(claim >= 0 && send > claim, "The claim must be acquired before any outbound email request.");
assert.match(handler, /if \(claimError \|\| !claimedReminder\)[\s\S]*?continue;/,
  "An unclaimed occurrence must never be sent.");
assert.match(handler, /update\(\{ delivery_claimed_at: null \}\)[\s\S]*?eq\("delivery_claimed_at", claimTime\)/,
  "Failed email delivery must release only the current invocation's claim.");
assert.match(handler, /delivery_claimed_at: null[\s\S]*?eq\("delivery_claimed_at", claimTime\)/,
  "Successful one-off and recurring deliveries must clear the current claim.");
assert.match(handler, /Idempotency-Key": `feed-reminder\/\$\{reminder\.id\}\/\$\{reminder\.scheduled_at\}`/,
  "Resend idempotency must remain as a second layer against retry duplicates.");
console.log("Feed reminder delivery claim audit passed: atomic per-occurrence lease, bounded recovery, claim-before-send, conditional release and idempotent delivery.");
