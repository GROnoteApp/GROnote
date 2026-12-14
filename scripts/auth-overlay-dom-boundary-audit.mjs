import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");

function section(startMarker, endMarker, description) {
  const start = app.indexOf(startMarker);
  assert.notEqual(start, -1, "Missing " + description + " start marker.");
  const end = app.indexOf(endMarker, start);
  assert.notEqual(end, -1, "Missing " + description + " end marker.");
  return app.slice(start, end);
}

const emailPending = section(
  "function showGROnoteEmailChangePendingScreen()",
  "function stopGROnoteIdleProtection()",
  "email-change pending screen"
);
assert.match(emailPending, /overlay\.innerHTML = `[\s\S]*?Please confirm your email address/,
  "Email-change confirmation screen must retain its fixed trusted template.");
assert.match(emailPending, /getElementById\('gronote-email-change-pending-login'\)\?\.addEventListener/,
  "Email-change login action must be attached as a DOM event listener.");
assert.doesNotMatch(emailPending, /\$\{[^}]+\}/,
  "Email-change screen must not interpolate account or URL data into HTML.");

const mfaStart = app.indexOf("async function ensureGROnoteMfaVerified");
assert.notEqual(mfaStart, -1, "Missing MFA verification entry point.");
const mfaOverlayStart = app.indexOf("overlay.innerHTML =", mfaStart);
assert.notEqual(mfaOverlayStart, -1, "Missing MFA gate template.");
const mfaAppend = app.indexOf("document.documentElement.appendChild(overlay)", mfaOverlayStart);
assert.notEqual(mfaAppend, -1, "Missing MFA gate insertion.");
const mfaTemplate = app.slice(mfaOverlayStart, mfaAppend);
assert.match(mfaTemplate, /^overlay\.innerHTML = '[\s\S]*Two-step verification[\s\S]*Authenticator code/,
  "MFA gate must use the fixed, trusted authentication prompt template.");
assert.doesNotMatch(mfaTemplate, /\$\{|\+\s*(?:currentUser|error|detail|response)/,
  "MFA gate must not interpolate user, error, or upstream response data into HTML.");
assert.match(app.slice(mfaAppend, mfaAppend + 1400), /querySelector\('#gronote-mfa-gate-code'\)/,
  "MFA controls must be queried from the inserted overlay, not constructed from untrusted markup.");

console.log("Authentication overlay DOM-boundary audit passed (fixed templates, no untrusted HTML interpolation, and DOM-bound event/control handling).");
