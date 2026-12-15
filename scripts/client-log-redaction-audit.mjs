import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const allowedMessages = new Map([
  ["scripts/inline-01.js", ["Could not identify GROnote account setup navigation."]],
  ["scripts/inline-02.js", ["GROnote emergency startup fallback activated."]],
  ["scripts/inline-03.js", ["Could not identify page navigation type."]],
  ["scripts/inline-04.js", ["GROnote offline preparation could not start."]],
  ["scripts/auth-events.js", ["GROnote account handler is unavailable.", "GROnote invitation password handler is unavailable."]],
  // Scan every separately loaded browser runtime script, not only the first
  // four generated inline bundles. This keeps new diagnostics in later bundles
  // subject to the same static-message-only rule.
  ["scripts/inline-05.js", null],
  ["scripts/inline-06.js", null],
  ["scripts/inline-07.js", null],
  ["scripts/inline-08.js", null],
  ["scripts/inline-09.js", null],
  ["scripts/inline-10.js", null],
  ["scripts/inline-11.js", null],
  ["scripts/inline-12.js", null],
  ["scripts/inline-13.js", null],
  ["scripts/inline-14.js", null],
  ["scripts/inline-15.js", null],
  ["scripts/inline-16.js", null],
  ["scripts/inline-17.js", null],
  ["scripts/inline-18.js", null],
  ["scripts/inline-19.js", null],
  ["scripts/inline-20.js", null],
  ["scripts/inline-21.js", null],
  ["scripts/inline-22.js", null],
  ["scripts/feed-reminder-events.js", null],
  ["scripts/journal-events.js", null],
  ["scripts/qr-nfc-events.js", null],
  ["scripts/settings-events.js", null],
  ["service-worker.js", null],
  ["app.js", null]
]);

let checked = 0;
for (const [path, messages] of allowedMessages) {
  const source = readFileSync(path, "utf8");
  for (const [index, rawLine] of source.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!/console\.(?:log|info|debug|warn|error)\s*\(/.test(line)) continue;
    checked++;
    const match = line.match(/console\.(?:log|info|debug|warn|error)\(\s*(["'])(.*?)\1\s*\)/);
    assert.ok(match, path + ":" + (index + 1) + " must not log dynamic values or exception objects.");
    if (messages) assert.ok(messages.includes(match[2]), path + ":" + (index + 1) + " contains an unapproved browser diagnostic.");
  }
}
assert.ok(checked >= 7, "The client log audit must cover the expected browser diagnostic surface.");
assert.ok(!readFileSync("app.js", "utf8").includes("GROnote auth-state processing failed:', error"),
  "Auth-state failures must not emit raw exception objects to the browser console.");
console.log("Browser runtime diagnostic redaction audit passed (" + checked + " static messages).");
