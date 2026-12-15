import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");

// Email-change confirmation invalidates the old local Auth session. Clear
// private signed photo URLs before that session is discarded.
const emailStart = app.indexOf("if (isEmailChangeConfirmation)");
const emailEnd = app.indexOf("// Do not allow an expired startup restore", emailStart);
assert.ok(emailStart >= 0 && emailEnd > emailStart, "Email-change confirmation cleanup must exist.");
const emailChange = app.slice(emailStart, emailEnd);
const emailCacheClear = emailChange.indexOf("clearJournalPhotoUrlCacheForUser(currentUser?.id || session?.user?.id)");
const emailSignOut = emailChange.indexOf("restoreClient.auth.signOut({ scope: 'local' })");
assert.ok(emailCacheClear >= 0 && emailSignOut > emailCacheClear,
  "Email-change confirmation must clear the departing account's signed photo URLs before local sign-out.");

// Password-recovery sessions must not retain the previous account's signed
// photo URLs while the garden UI is reset for the recovery-only screen.
const listenerStart = app.indexOf("restoreClient.auth.onAuthStateChange(");
const listenerEnd = app.indexOf("function formatGROnoteSyncTime()", listenerStart);
assert.ok(listenerStart >= 0 && listenerEnd > listenerStart, "The Supabase auth-state listener must exist.");
const listener = app.slice(listenerStart, listenerEnd);
const recoveryStart = listener.indexOf("if (event === 'PASSWORD_RECOVERY' && !isFloraInviteFlow)");
const recoveryEnd = listener.indexOf("if (isFloraInviteFlow)", recoveryStart);
assert.ok(recoveryStart >= 0 && recoveryEnd > recoveryStart, "Password recovery event handling must exist.");
const recovery = listener.slice(recoveryStart, recoveryEnd);
const recoveryClear = recovery.indexOf("clearJournalPhotoUrlCacheForUser(currentUser?.id || session?.user?.id)");
const recoveryReset = recovery.indexOf("currentUser = null");
assert.ok(recoveryClear >= 0 && recoveryReset > recoveryClear,
  "Password recovery must clear private photo URLs before resetting the active account.");

// An auth event with no session covers remote sign-out, token/session expiry
// and revocation in another tab. It must clear the previous account's private
// photo cache before resetting account state and rendering the signed-out UI.
const signedOutMarker = "} else {\n                            clearJournalPhotoUrlCacheForUser(currentUser?.id);\n                            stopGROnoteIdleProtection();\n                            currentUser = null;\n                            resetFloraAccountStateForSignedOut();";
assert.ok(listener.includes(signedOutMarker),
  "Auth-driven signed-out events must clear the old account's signed photo URL cache before account reset.");
const signedOutStart = listener.indexOf(signedOutMarker);
const signedOutEnd = listener.indexOf("updateAuthUI(false)", signedOutStart);
assert.ok(signedOutStart >= 0 && signedOutEnd > signedOutStart,
  "The signed-out event must complete cache cleanup before displaying the signed-out state.");

// Explicit sign-out and idle-session expiry remain independently protected,
// so all account-exit paths have the same cache cleanup guarantee.
assert.ok(app.includes("clearJournalPhotoUrlCacheForUser(currentUser?.id);\n            ++floraAuthRestoreGeneration;\n            currentUser = null"),
  "Manual sign-out must clear private photo URLs before invalidating the active account.");
assert.ok(app.includes("clearJournalPhotoUrlCacheForUser(requestedUserId);\n            try {\n                await requestedClient.auth.signOut({ scope: 'local' })"),
  "Idle-session expiry must clear private photo URLs before local sign-out.");

console.log("Auth-event private photo cache cleanup audit passed: email-change confirmation, password recovery, remote sign-out/session expiry, manual sign-out and idle timeout.");
