import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLimitedRequestBody } from "../supabase/functions/_shared/request-body.js";

function makeRequest(body = null, headers = {}) {
  const init = { method: "POST", headers };
  if (body !== null) {
    init.body = body;
    init.duplex = "half";
  }
  return new Request("https://example.test/edge", init);
}

assert.deepEqual(await readLimitedRequestBody(makeRequest("hello"), 32), { rawBody: "hello" });
assert.deepEqual(await readLimitedRequestBody(makeRequest(), 32), { rawBody: "" });
assert.deepEqual(await readLimitedRequestBody(makeRequest(null, { "content-length": "100" }), 32), {
  error: "Request is too large", status: 413
});
assert.deepEqual(await readLimitedRequestBody(makeRequest(null, { "content-length": "1x" }), 32), {
  error: "Invalid request length", status: 400
});

const oversizedStream = new ReadableStream({
  start(controller) {
    controller.enqueue(new Uint8Array(20));
    controller.close();
  }
});
assert.deepEqual(await readLimitedRequestBody(makeRequest(oversizedStream), 10), {
  error: "Request is too large", status: 413
});

const invalidUtf8Stream = new ReadableStream({
  start(controller) {
    controller.enqueue(new Uint8Array([0xff, 0xfe]));
    controller.close();
  }
});
assert.deepEqual(await readLimitedRequestBody(makeRequest(invalidUtf8Stream), 10), {
  error: "Invalid request encoding", status: 400
});

const stalledStream = new ReadableStream({ start() {} });
assert.deepEqual(await readLimitedRequestBody(makeRequest(stalledStream), 1024, 20), {
  error: "Request body read timed out", status: 408
});

await assert.rejects(readLimitedRequestBody(makeRequest(), 0), /Invalid request body size limit/);
await assert.rejects(readLimitedRequestBody(makeRequest(), 11 * 1024 * 1024), /Invalid request body size limit/);
await assert.rejects(readLimitedRequestBody(makeRequest(), 32, 0), /Invalid request body read timeout/);
await assert.rejects(readLimitedRequestBody(makeRequest(), 32, 31_000), /Invalid request body read timeout/);

const helper = readFileSync("supabase/functions/_shared/request-body.js", "utf8");
assert.match(helper, /DEFAULT_READ_TIMEOUT_MS = 10_000/);
assert.match(helper, /Promise\.race\(\[reader\.read\(\), timeout\]\)/);
assert.match(helper, /totalBytes > maxBytes/);
assert.match(helper, /clearTimeout\(timeoutId\)/);
assert.match(helper, /reader\.cancel\(\)/);

const endpoints = [
  ["supabase/functions/username-login/index.ts", "readLimitedRequestBody(req, 8192)"],
  ["supabase/functions/username-password-reset/index.ts", "readLimitedRequestBody(req, 8192)"],
  ["supabase/functions/admin-users/index.ts", "readLimitedRequestBody(req, 16384)"],
  ["supabase/functions/send-app-feedback/index.ts", "readLimitedRequestBody(req, maxRequestBytes, 10_000)"]
];
for (const [path, call] of endpoints) {
  const source = readFileSync(path, "utf8");
  assert.ok(source.includes('import { readLimitedRequestBody } from "../_shared/request-body.js";'), path);
  assert.ok(source.includes(call), path);
  assert.doesNotMatch(source, /req\.body\?\.getReader\(\)/, path + " must use the shared reader");
}
console.log("Timed and bounded request-body audit passed.");
