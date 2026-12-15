import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const runner = readFileSync("scripts/run-security-audits.mjs", "utf8");
const environmentStart = runner.indexOf("const auditEnvironment = Object.fromEntries(");
const environmentEnd = runner.indexOf("\n\nconst concurrency", environmentStart);

assert.ok(environmentStart >= 0 && environmentEnd > environmentStart,
  "The audit runner must define a dedicated child-process environment.");
const environmentBlock = runner.slice(environmentStart, environmentEnd);
assert.match(environmentBlock, /\["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "SystemRoot", "WINDIR"\]/,
  "Only required platform and temporary-directory variables may be inherited.");
assert.match(environmentBlock, /\.filter\(\(key\) => typeof process\.env\[key\] === "string"\)/);
assert.match(environmentBlock, /\.map\(\(key\) => \[key, process\.env\[key\]\]\)/);
assert.match(runner, /env: auditEnvironment/);
assert.doesNotMatch(runner, /env:\s*process\.env/,
  "Audit child processes must not inherit the complete CI environment.");
assert.doesNotMatch(environmentBlock, /GITHUB_|ACTIONS_|TOKEN|SECRET|SUPABASE|RESEND|CLOUDFLARE|NODE_OPTIONS/,
  "CI credentials and runtime-control variables must not be added to the allowlist.");

console.log("Security audit runner environment boundary passed: child processes inherit only the required platform environment.");
