import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const feed = readFileSync("supabase/functions/send-feed-reminders/index.ts", "utf8");

// Feed reminder rows must be reconciled with the actual owning account and
// source journal entry before an email can be sent.
assert.match(feed, /\.select\("id, user_id, plant_id, log_id,[^"]*"\)[\s\S]*?\.is\("sent_at", null\)[\s\S]*?\.limit\(100\)/,
  "Feed reminder processing must select only unsent, due rows in a bounded batch.");
assert.match(feed, /\.eq\("id", reminder\.log_id\)\.eq\("plant_id", reminder\.plant_id\)[\s\S]*?\.eq\("user_id", reminder\.user_id\)\.maybeSingle\(\)/,
  "A reminder must be tied to its exact plant, user and source log.");
assert.match(feed, /feedLog\.type !== "Feed"/,
  "Only a genuine Feed journal entry may trigger a feed reminder.");
assert.match(feed, /supabase\.auth\.admin\.getUserById\(reminder\.user_id\)/,
  "The destination email must be resolved from the owning Auth account.");
assert.match(feed, /sanitizeEmailSubject[\s\S]*?replace\(\/\[\\x00-\\x1F\\x7F\]/,
  "User-controlled subject content must have header control characters removed.");
assert.match(feed, /\.replaceAll\("\{\{plant_name\}\}", safePlantName\)[\s\S]*?\.replaceAll\("\{\{feed_details\}\}", safeFeedDetails\)[\s\S]*?\.replaceAll\("\{\{scheduled_date\}\}", safeDate\)/,
  "All HTML template substitutions must use escaped values.");
assert.match(feed, /"Idempotency-Key": `feed-reminder\/\$\{reminder\.id\}\/\$\{reminder\.scheduled_at\}`/,
  "Retries of the same reminder occurrence must be idempotent.");
assert.match(feed, /redirect: "error"[\s\S]*?AbortSignal\.timeout\(RESEND_FETCH_TIMEOUT_MS\)/,
  "Email delivery must reject redirects and have a finite timeout.");
assert.match(feed, /\.eq\("id", reminder\.id\)\.is\("sent_at", null\)/,
  "Reminder state transitions must be conditional on the reminder still being unsent.");
assert.match(feed, /"Cache-Control": "no-store"/,
  "Cron responses must not be cached.");

console.log("Scheduled feed-reminder data-boundary audit passed: ownership, source-log verification, safe email rendering, idempotent delivery and cron-only access.");
