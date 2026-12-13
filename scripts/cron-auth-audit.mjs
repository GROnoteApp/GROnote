import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isCronBearerAuthorized } from "../supabase/functions/_shared/cron-auth.js";

const secret = "gronote-cron-secret-".padEnd(64, "x");
const request = value => new Request("https://example.test/cron", {
  method: "POST",
  headers: value === null ? {} : { Authorization: value }
});

assert.equal(await isCronBearerAuthorized(request("Bearer " + secret), secret), true);
assert.equal(await isCronBearerAuthorized(request("Bearer " + secret.slice(0, -1) + "y"), secret), false);
assert.equal(await isCronBearerAuthorized(request(null), secret), false);
assert.equal(await isCronBearerAuthorized(request(secret), secret), false);
assert.equal(await isCronBearerAuthorized(request("bearer " + secret), secret), false);
assert.equal(await isCronBearerAuthorized(request("Bearer  " + secret), secret), false);
assert.equal(await isCronBearerAuthorized(request("Bearer " + "z".repeat(2048)), secret), false);
assert.equal(await isCronBearerAuthorized(request("Bearer " + secret), "short"), false);
assert.equal(await isCronBearerAuthorized(request("Bearer " + secret), "x".repeat(1025)), false);

const helper = readFileSync("supabase/functions/_shared/cron-auth.js", "utf8");
assert.match(helper, /new Uint8Array\(MAX_SECRET_BYTES\)/);
assert.match(helper, /crypto\.subtle\.digest\("SHA-256"/);
assert.match(helper, /for \(let index = 0; index < expectedBytes\.length; index\+\+\)/);
assert.doesNotMatch(helper, /expectedValue\s*===\s*suppliedValue/);

for (const path of [
  "supabase/functions/send-feed-reminders/index.ts",
  "supabase/functions/weekly-govee-summary/index.ts",
  "supabase/functions/govee-sensor-sampler/index.ts",
  "supabase/functions/weekly-outdoor-weather/index.ts"
]) {
  const source = readFileSync(path, "utf8");
  assert.match(source, /isCronBearerAuthorized\(req, cronSecret\)/, path + " must use shared cron authentication");
}
console.log("Constant-time cron authentication audit passed.");
