import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const runnerPath = "scripts/run-security-audits.mjs";
const runner = readFileSync(runnerPath, "utf8");

assert.match(runner, /const auditTimeoutMs = 120_000;/,
  "The security audit runner must enforce a finite per-audit execution deadline.");
assert.match(runner, /const maxOutputBytes = 1024 \* 1024;/,
  "The security audit runner must enforce a finite combined output capture limit.");
assert.match(runner, /setTimeout\(\(\) => \{[\s\S]*?auditTimeoutMs[\s\S]*?child\.kill\("SIGKILL"\)/,
  "Timed-out audits must be terminated rather than left running.");
assert.match(runner, /Buffer\.byteLength\(chunk, "utf8"\)/,
  "Output accounting must use UTF-8 byte length rather than character count.");
assert.match(runner, /capturedBytes \+ chunkBytes > maxOutputBytes/,
  "Output capture must stop before exceeding its configured byte limit.");
assert.match(runner, /failureReason = "Audit output exceeded[\s\S]*?child\.kill\("SIGKILL"\)/,
  "An audit that exceeds the output limit must be terminated and marked as failed.");
assert.match(runner, /code: failureReason \? 1 : \(code \?\? 1\)/,
  "Timeout and output-limit termination must not be mistaken for a successful audit.");
assert.match(runner, /clearTimeout\(timeout\)/,
  "Completed audits must clear their timeout handles.");
assert.match(runner, /"scripts\/security-audit-runner-resource-boundary-audit\.mjs"/,
  "The runner resource-boundary audit must be registered in the parallel audit batch.");

console.log("Security audit runner resource-boundary audit passed (finite runtime, bounded UTF-8 output, forced termination, and failure propagation).");
