import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("scripts/auth-events.js", "utf8");

function section(startMarker, endMarker, label) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, "Missing " + label + " start marker.");
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, "Missing " + label + " end marker.");
  return source.slice(start, end);
}

const uiActions = section("const uiActions = {", "\n    };", "UI action allowlist");
for (const action of [
  "show-plants", "show-scanner", "add-plant", "show-active-plants",
  "show-settings", "toggle-plant-search", "show-compost", "start-nfc-scan",
  "start-qr-scan", "close-scan-options", "stop-qr-scan", "stop-nfc-scan",
  "save-scanner-preference", "open-feedback", "close-feedback",
  "remove-feedback-screenshot", "close-plant-modal"
]) {
  assert.ok(uiActions.includes("'" + action + "'"), "Missing approved UI action: " + action);
}
assert.match(source, /const action = uiActions\[actionElement\.dataset\.uiAction\];\s*if \(action\) action\(\);/,
  "UI data attributes must resolve through the fixed action allowlist.");
assert.doesNotMatch(source, /window\s*\[\s*actionElement\.dataset\.uiAction\s*\]/,
  "UI markup must never select arbitrary global functions.");

const changeActions = section("const changeActions = {", "\n    };", "change action allowlist");
for (const action of ["toggle-multisow-fields", "update-multisow-labels", "update-multisow-total"]) {
  assert.ok(changeActions.includes("'" + action + "'"), "Missing approved change action: " + action);
}
assert.match(source, /const action = changeActions\[target\.dataset\.uiChangeAction\];\s*if \(action\) action\(\);/,
  "Change/input attributes must resolve through a fixed action allowlist.");

const authActions = section("const actions = {", "\n    };", "authentication action allowlist");
for (const [action, handler] of [
  ["login", "handleSupabaseLogin"],
  ["reset-password", "handleSupabasePasswordReset"],
  ["show-signup", "showSupabaseSignUpView"],
  ["sign-up", "handleSupabaseSignUp"],
  ["show-login", "showSupabaseLoginView"],
  ["change-password", "handleSupabaseChangePassword"],
  ["sign-out", "handleSupabaseSignOut"],
  ["complete-invite", "completeFloraInviteRegistration"],
  ["send-invite-recovery", "sendFloraInviteRecoveryEmail"],
  ["leave-invite", "leaveFloraInviteScreen"]
]) {
  const key = action === "login" ? "login" : "'" + action + "'";
  assert.ok(authActions.includes(key + ": '" + handler + "'"),
    "Authentication action must map to its explicitly approved handler: " + action);
}
assert.match(source, /const handlerName = actions\[action\];\s*if \(handlerName\) invoke\(handlerName\);/,
  "Authentication markup must resolve handlers through the fixed action allowlist.");
assert.doesNotMatch(source, /invoke\(\s*actionElement\.dataset\.|window\s*\[\s*actionElement\.dataset\.authAction/,
  "Authentication markup must not directly choose a global handler.");
const invokeCalls = [...source.matchAll(/\binvoke\(([^)]*)\)/g)].map(match => match[1].trim());
assert.deepEqual(invokeCalls, ["handlerName", "'handleSupabaseLogin'"],
  "Global handler lookup may only receive a mapped handler or the fixed login handler.");

assert.ok(source.includes("const target = event.target instanceof Element ? event.target : null;") &&
  source.includes("target && target.closest('[data-ui-action]')"),
  "UI click delegation must validate the event target and resolve the closest action element.");
assert.ok(source.includes("const target = event.target instanceof Element ? event.target : null;") &&
  source.includes("target.closest('[data-auth-action]')"),
  "Authentication click delegation must validate the event target and resolve the closest action element.");
assert.match(source, /target\.matches\('\[data-ui-submit="send-feedback"\]'\)/,
  "Feedback submission must remain explicitly scoped.");
assert.match(source, /target\.matches\('\[data-ui-submit="plant-form"\]'\)/,
  "Plant submission must remain explicitly scoped.");
assert.match(source, /target\.matches\('\[data-ui-change="feedback-screenshot"\]'\)/,
  "Feedback screenshot handling must remain explicitly scoped.");
assert.match(source, /target\.matches\('\[data-auth-enter-login="true"\]'\)/,
  "Enter-to-login handling must remain explicitly scoped.");

assert.doesNotMatch(source, /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write|\beval\s*\(|new\s+Function\s*\(/,
  "Delegated account handlers must not add HTML parsing or dynamic code execution.");
assert.ok(source.includes("'use strict';"), "Account event module must remain strict-mode.");

console.log("Authentication event delegation boundary audit passed (fixed UI/change/auth allowlists, scoped event targets, and no dynamic HTML/code execution).");
