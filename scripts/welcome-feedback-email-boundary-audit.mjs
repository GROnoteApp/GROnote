import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const welcome = readFileSync("supabase/functions/send-welcome-email/index.ts", "utf8");
const feedback = readFileSync("supabase/functions/send-app-feedback/index.ts", "utf8");

function before(source, first, second, message) {
  const a = source.indexOf(first);
  const b = source.indexOf(second);
  assert.ok(a >= 0, message + " (missing first control)");
  assert.ok(b >= 0, message + " (missing second control)");
  assert.ok(a < b, message);
}

assert.match(welcome, /origin !== allowedOrigin/);
assert.match(welcome, /req\.method !== "POST"/);
assert.match(welcome, /Authorization: authorization/);
assert.match(welcome, /\/auth\/v1\/user/);
assert.match(welcome, /readJsonResponseLimited\(userResponse, 262_144\)/);
assert.match(welcome, /const email = typeof user\.email === "string" \? user\.email : ""/);
assert.match(welcome, /const username = typeof user\.user_metadata\?\.username === "string"/);
assert.doesNotMatch(welcome, /req\.json\(|readLimitedRequestBody|body\.email|body\.username/,
  "Welcome email recipient and username must not be caller-supplied.");
assert.match(welcome, /gronote_admin_session_is_active/);
assert.match(welcome, /sessionId/);
assert.match(welcome, /sessionCheckError/);
assert.match(welcome, /activeSession !== true/);
assert.match(welcome, /cf-connecting-ip/);
assert.doesNotMatch(welcome, /x-forwarded-for|x-real-ip/i);
assert.match(welcome, /welcome-email-ip:/);
assert.match(welcome, /welcome-email-user:/);
assert.match(welcome, /ipRateError|ipAllowed !== true/);
assert.match(welcome, /rateError|allowed !== true/);
assert.match(welcome, /escapeHtml\(username\)/);
assert.match(welcome, /https:\/\/gronote\.pages\.dev\//);
assert.match(welcome, /AbortSignal\.timeout\(RESEND_FETCH_TIMEOUT_MS\)/);
assert.match(welcome, /redirect: "error"/);
assert.match(welcome, /Idempotency-Key/);
assert.match(welcome, /safeErrorCode\(error\)/);
assert.doesNotMatch(welcome, /console\.(?:log|info|debug|warn|error)\([^\n]*(?:authorization|bearerToken|serviceKey|resendKey)/i);
before(welcome, "activeSession !== true", 'p_key: "welcome-email-ip:"',
  "Welcome email rate limits must run only after active-session validation.");
before(welcome, 'p_key: "welcome-email-user:"', 'fetch("https://api.resend.com/emails"',
  "Welcome email delivery must be rate-limited before the provider call.");

assert.match(feedback, /requestOrigin !== allowedOrigin/);
assert.match(feedback, /req\.method !== "POST"/);
assert.match(feedback, /authClient\.auth\.getUser\(token\)/);
assert.match(feedback, /gronote_admin_session_is_active/);
assert.match(feedback, /activeSession !== true/);
assert.match(feedback, /cf-connecting-ip/);
assert.doesNotMatch(feedback, /x-forwarded-for|x-real-ip/i);
assert.match(feedback, /feedback-ip:/);
assert.match(feedback, /feedback-user:/);
assert.match(feedback, /readLimitedRequestBody\(req, maxRequestBytes, 10_000\)/);
assert.match(feedback, /body\.screenshot/);
assert.match(feedback, /allowedImageTypes/);
assert.match(feedback, /maxScreenshotBytes/);
assert.match(feedback, /validSignature/);
assert.match(feedback, /escapeHtml|safeErrorCode/);
assert.match(feedback, /redirect: "error"/);
assert.match(feedback, /AbortSignal\.timeout\(RESEND_FETCH_TIMEOUT_MS\)/);
assert.match(feedback, /safeErrorCode\(error\)/);
assert.doesNotMatch(feedback, /console\.(?:log|info|debug|warn|error)\([^\n]*(?:authorization|serviceKey|apiKey|token)/i);
before(feedback, "activeSession !== true", 'p_key: "feedback-ip:"',
  "Feedback rate limits must run only after active-session validation.");
before(feedback, 'p_key: "feedback-user:"', "readLimitedRequestBody(",
  "Feedback request parsing must follow rate-limit enforcement.");
before(feedback, "validSignature", 'attachments.push({ filename: safeFilename, content })',
  "Screenshot attachments must pass file-signature validation before being queued.");

console.log("Welcome email and feedback Edge Function identity, session, rate-limit, request, attachment, delivery and logging boundary audits passed.");
