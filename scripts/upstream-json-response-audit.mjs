import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readJsonResponseLimited } from "../supabase/functions/_shared/upstream-json.js";

const json = new Response('{"ok":true,"count":3}', {
  headers: { "content-type": "application/json; charset=utf-8" }
});
assert.deepEqual(await readJsonResponseLimited(json, 128), { ok: true, count: 3 });

const problem = new Response('{"type":"about:blank"}', {
  headers: { "content-type": "application/problem+json" }
});
assert.deepEqual(await readJsonResponseLimited(problem, 128), { type: "about:blank" });

await assert.rejects(
  readJsonResponseLimited(new Response("<html>not json</html>", { headers: { "content-type": "text/html" } }), 128),
  /Unexpected upstream response content type/
);
await assert.rejects(
  readJsonResponseLimited(new Response("{invalid", { headers: { "content-type": "application/json" } }), 128),
  SyntaxError
);
await assert.rejects(
  readJsonResponseLimited(new Response('{"oversized":true}', {
    headers: { "content-type": "application/json", "content-length": "1000" }
  }), 128),
  /Upstream JSON response is too large/
);
const streamed = new Response(new ReadableStream({
  start(controller) {
    controller.enqueue(new TextEncoder().encode('{"data":"'));
    controller.enqueue(new TextEncoder().encode("x".repeat(256)));
    controller.enqueue(new TextEncoder().encode('"}'));
    controller.close();
  }
}), { headers: { "content-type": "application/json" } });
await assert.rejects(readJsonResponseLimited(streamed, 128), /Upstream JSON response is too large/);
await assert.rejects(readJsonResponseLimited(new Response("{}"), 128), /Unexpected upstream response content type/);
await assert.rejects(readJsonResponseLimited(new Response("{}"), 0), /Invalid upstream JSON response size limit/);
await assert.rejects(readJsonResponseLimited(new Response("{}"), 3 * 1024 * 1024), /Invalid upstream JSON response size limit/);

const helper = readFileSync("supabase/functions/_shared/upstream-json.js", "utf8");
assert.match(helper, /response\.body\?\.getReader\(\)/);
assert.match(helper, /totalBytes > maxBytes/);
assert.match(helper, /TextDecoder\("utf-8", \{ fatal: true \}\)/);
for (const path of [
  "supabase/functions/govee-sensor-sampler/index.ts",
  "supabase/functions/govee-sensor/index.ts",
  "supabase/functions/send-welcome-email/index.ts",
  "supabase/functions/username-login/index.ts",
  "supabase/functions/weekly-outdoor-weather/index.ts"
]) {
  const source = readFileSync(path, "utf8");
  assert.match(source, /readJsonResponseLimited\(/, path + " must use bounded upstream JSON parsing");
  assert.doesNotMatch(source, /(?:authData|user|devicesResult|stateResult|weather) = await \w+Response\.json\(\)/, path + " must not parse upstream JSON without the size limit");
}
console.log("Bounded upstream JSON response audit passed.");
