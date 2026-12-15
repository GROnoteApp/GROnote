import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");

// The Remember me choice is scoped to the current browser tab/session. A
// closed browser session must not silently inherit an earlier choice.
assert.ok(app.includes("window.sessionStorage.getItem('flora_remember_me')"),
  "Remember me preference must be read from sessionStorage.");
assert.ok(app.includes("window.sessionStorage.setItem('flora_remember_me', rememberMeInput.checked ? 'true' : 'false')"),
  "Remember me preference must remain session-scoped.");

// The Auth adapter selects persistent localStorage only when Remember me is
// checked; otherwise it uses sessionStorage. Removing a token clears both
// locations so a stale copy cannot survive a storage-mode change.
const storageStart = app.indexOf("const floraLoginStorage = {");
const storageEnd = app.indexOf("supabaseClient = window.supabase.createClient", storageStart);
assert.ok(storageStart >= 0 && storageEnd > storageStart, "Normal sign-in storage adapter must exist.");
const storage = app.slice(storageStart, storageEnd);
assert.ok(storage.includes("rememberMeInput?.checked === false ? window.sessionStorage : window.localStorage"),
  "The sign-in adapter must select sessionStorage when Remember me is unchecked.");
assert.ok(storage.includes("getItem: (key) =>"), "The adapter must implement Auth getItem.");
assert.ok(storage.includes("setItem: (key, value) =>"), "The adapter must implement Auth setItem.");
assert.ok(storage.includes("removeItem: (key) =>"), "The adapter must implement Auth removeItem.");
assert.ok(storage.includes("window.localStorage.removeItem(key);\n                            window.sessionStorage.removeItem(key);"),
  "Auth token removal must clear both persistent and session storage.");

// Invitation/recovery links must use a distinct Auth storage namespace so
// temporary setup sessions cannot overwrite an existing normal app session.
const clientInitStart = app.indexOf("supabaseClient = window.supabase.createClient(url, key, isFloraInviteFlow");
const clientInitEnd = app.indexOf("setFloraLoginButtonState(true)", clientInitStart);
assert.ok(clientInitStart >= 0 && clientInitEnd > clientInitStart, "Auth client initialization must exist.");
const clientInit = app.slice(clientInitStart, clientInitEnd);
assert.ok(clientInit.includes("storageKey: 'flora-invite-auth-token'"),
  "Invite and recovery flows must use a dedicated Auth storage key.");
assert.ok(clientInit.includes("storage: floraLoginStorage"),
  "Normal sign-in must use the Remember me-aware storage adapter.");
assert.ok(/isFloraInviteFlow\s*\?/.test(clientInit),
  "The dedicated invite storage key must be selected only for invite/recovery routes.");

// After password setup, only the newly verified sign-in session is transferred
// to the normal app client; the temporary invite client is then signed out.
const transferStart = app.indexOf("// Sign in with the newly chosen password");
const transferEndMarker = app.indexOf("window.location.replace(window.location.pathname)", transferStart);
const transferEnd = transferEndMarker + "window.location.replace(window.location.pathname)".length;
assert.ok(transferStart >= 0 && transferEnd > transferStart, "Verified account setup session transfer must exist.");
const transfer = app.slice(transferStart, transferEnd);
assert.ok(transfer.includes("supabaseClient.auth.signInWithPassword({"),
  "Account setup must obtain a fresh password-authenticated session.");
assert.ok(transfer.includes("const appClient = window.supabase.createClient(appUrl, appKey)"),
  "The normal app session must use a separate client from the temporary invite client.");
assert.ok(transfer.includes("appClient.auth.setSession({\n                    access_token: signedIn.session.access_token,\n                    refresh_token: signedIn.session.refresh_token"),
  "Only the newly authenticated session tokens may be transferred.");
assert.ok(transfer.includes("await supabaseClient.auth.signOut();"),
  "The temporary invite client must be signed out after successful session transfer.");
assert.ok(transfer.includes("window.location.replace(window.location.pathname)"),
  "The invite/setup URL and its authentication query parameters must be removed after setup.");

// Token material must never be written to application diagnostics.
const diagnosticLines = app.split("\n").filter(line => /console\.(?:log|info|warn|error)\s*\(/.test(line));
for (const line of diagnosticLines) {
  assert.equal(/access_token|refresh_token|authorization\s*[:=]|password\s*[:=]/i.test(line), false,
    "Authentication secrets must not appear in console diagnostics.");
}

console.log("Browser Auth session-storage boundary audit passed: tab-scoped Remember me preference, correct local/session storage selection, dual-store token removal, isolated invite namespace, verified session transfer and secret-free diagnostics.");
