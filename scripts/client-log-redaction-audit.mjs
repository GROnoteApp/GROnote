import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Browser-console diagnostics can be copied into support reports. Keep runtime
// messages static so exception objects, URL parameters and account state cannot
// accidentally be exposed through diagnostic output.
const allowedMessages = new Map([
  ["scripts/inline-01.js", ["Could not identify GROnote account setup navigation."]],
  ["scripts/inline-02.js", ["GROnote emergency startup fallback activated."]],
  ["scripts/inline-03.js", ["Could not identify page navigation type."]],
  ["scripts/inline-04.js", ["GROnote offline preparation could not start."]],
  ["scripts/auth-events.js", [
    "GROnote account handler is unavailable.",
    "GROnote invitation password handler is unavailable."
  ]],
  ["app.js", ["GROnote auth-state processing failed."]]
]);

let checked = 0;
for (const [path, messages] of allowedMessages) {
  const source = readFileSync(path, "utf8");
  for (const [index, rawLine] of source.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!/console\.(?:log|info|debug|warn|error)\s*\(/.test(line)) continue;
    checked++;
    const match = line.match(/^.*console\.(?:log|info|debug|warn|error)\("([^"]*)"\);?\s*\)?;?$/);
    assert.ok(match, path + ":" + (index + 1) + " must not log dynamic values or exception objects.");
    assert.ok(messages.includes(match[1]), path + ":" + (index + 1) + " contains an unapproved browser diagnostic.");
  }
}
assert.ok(checked >= 7, "The client log audit must cover the expected browser diagnostic surface.");
assert.ok(!readFileSync("app.js", "utf8").includes("GROnote auth-state processing failed:', error"),
  "Auth-state failures must not emit raw exception objects to the browser console.");
console.log("Browser runtime diagnostic redaction audit passed (" + checked + " static messages).");
