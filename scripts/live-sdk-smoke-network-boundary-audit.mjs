import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function inspect(source) {
  const issues = [];
  const fetchHelpers = source.match(/async function fetchBounded\(/g) ?? [];
  if (fetchHelpers.length !== 2) {
    issues.push("must retain separate bounded response helpers for the primary SDK check and failure diagnostics.");
  }
  if (!/redirect:\s*['"]error['"]/.test(source)) {
    issues.push("network requests must reject redirects rather than following them.");
  }
  if (!/signal:\s*AbortSignal\.timeout\(10_000\)/.test(source)) {
    issues.push("network requests must have a finite 10-second timeout.");
  }
  if (!/content-length/.test(source) || !/totalBytes\s*>\s*max(?:Sdk|Diagnostic)Bytes/.test(source)) {
    issues.push("responses must enforce both declared and streamed byte limits.");
  }
  if (!/response\.body\?\.getReader\(\)/.test(source) || !/await reader\.read\(\)/.test(source)) {
    issues.push("responses must be streamed and measured instead of read without a bound.");
  }
  if (!/await reader\.cancel\(\)/.test(source)) {
    issues.push("oversized response streams must be cancelled immediately.");
  }
  return issues;
}

const fixtures = [
  { source: "async function fetchBounded(a,b){} async function fetchBounded(c){} redirect: 'error' signal: AbortSignal.timeout(10000) content-length totalBytes > maxSdkBytes response.body?.getReader() await reader.read() await reader.cancel()", valid: true },
  { source: "async function fetchBounded(a,b){} async function fetchBounded(c){} redirect: 'follow' signal: AbortSignal.timeout(10000) content-length totalBytes > maxSdkBytes response.body?.getReader() await reader.read() await reader.cancel()", valid: false },
  { source: "async function fetchBounded(a,b){} async function fetchBounded(c){} redirect: 'error' content-length totalBytes > maxSdkBytes response.body?.getReader() await reader.read() await reader.cancel()", valid: false },
  { source: "async function fetchBounded(a,b){} async function fetchBounded(c){} redirect: 'error' signal: AbortSignal.timeout(10000) content-length response.body?.getReader() await reader.read() await reader.cancel()", valid: false },
  { source: "async function fetchBounded(a,b){} async function fetchBounded(c){} redirect: 'error' signal: AbortSignal.timeout(10000) content-length totalBytes > maxSdkBytes response.body?.getReader() await reader.read()", valid: false },
  { source: "async function fetchBounded(a,b){} redirect: 'error' signal: AbortSignal.timeout(10000) content-length totalBytes > maxSdkBytes response.body?.getReader() await reader.read() await reader.cancel()", valid: false }
];
for (const fixture of fixtures) {
  assert.equal(inspect(fixture.source).length === 0, fixture.valid,
    "Live SDK smoke network boundary fixture failed.");
}

const workflowPath = ".github/workflows/live-sdk-smoke.yml";
const source = readFileSync(workflowPath, "utf8");
const issues = inspect(source);
assert.deepEqual(issues, [], "Live SDK smoke workflow network-boundary violations:\n" + issues.join("\n"));
console.log("Live SDK smoke network-boundary audit passed (bounded primary and diagnostic requests).");
