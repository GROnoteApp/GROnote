import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync("scripts/inline-09.js", "utf8");
const start = source.indexOf("async function readFeedbackResponseJson(response) {");
const end = source.indexOf("\n\n        async function sendAppFeedback(event)", start);
assert.ok(start >= 0 && end > start, "Feedback response reader must exist before the submit handler.");
const helperSource = source.slice(start, end);
const sandbox = { Uint8Array, TextDecoder, JSON, Number };
vm.runInNewContext(helperSource + "\nthis.readFeedbackResponseJson = readFeedbackResponseJson;", sandbox);
const readJson = sandbox.readFeedbackResponseJson;
const normalized = async response => JSON.parse(JSON.stringify(await readJson(response)));

assert.deepEqual(
  normalized(new Response('{"ok":true}', {
    headers: { "content-type": "application/json; charset=utf-8" }
  })))),
  { ok: true }
);
assert.deepEqual(await normalized(new Response('{"ok":true}', {
  headers: { "content-type": "text/html" }
})), {});
assert.deepEqual(await readJson(new Response('{"ok":true}', {
  headers: { "content-type": "application/json", "content-length": "70000" }
})), {});
assert.deepEqual(await readJson(new Response('{"ok":true}', {
  headers: { "content-type": "application/json", "content-length": "invalid" }
})), {});
assert.deepEqual(await normalized(new Response("{invalid", {
  headers: { "content-type": "application/json" }
})), {});

const oversized = new Response(new ReadableStream({
  start(controller) {
    controller.enqueue(new TextEncoder().encode('{"data":"'));
    controller.enqueue(new TextEncoder().encode("x".repeat(70 * 1024)));
    controller.enqueue(new TextEncoder().encode('"}'));
    controller.close();
  }
}), { headers: { "content-type": "application/json" } });
assert.deepEqual(await normalized(oversized), {});

assert.match(helperSource, /maxResponseBytes = 64 \* 1024/);
assert.match(helperSource, /response\.body\?\.getReader\(\)/);
assert.match(helperSource, /totalBytes > maxResponseBytes/);
assert.match(source, /readFeedbackResponseJson\(response\)/);
assert.doesNotMatch(source, /response\.json\(\)\.catch\(\(\) => \(\{\}\)\)/);
console.log("Browser feedback response-size audit passed.");
