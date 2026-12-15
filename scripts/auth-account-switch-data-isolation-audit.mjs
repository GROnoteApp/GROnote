import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const listenerStart = app.indexOf("restoreClient.auth.onAuthStateChange(");
const listenerEnd = app.indexOf("function formatGROnoteSyncTime(", listenerStart);
assert.ok(listenerStart >= 0 && listenerEnd > listenerStart, "Supabase auth-state listener must exist.");
const listener = app.slice(listenerStart, listenerEnd);

const mfaCheck = listener.indexOf("const mfaOk = await ensureGROnoteMfaVerified(null, session)");
const generationGuard = listener.indexOf("if (restoreGeneration !== floraAuthRestoreGeneration) return;", mfaCheck);
const switchStart = listener.indexOf("if (currentUser?.id && currentUser.id !== session.user.id)", generationGuard);
const switchEnd = listener.indexOf("currentUser = session.user;", switchStart);
assert.ok(mfaCheck >= 0 && generationGuard > mfaCheck && switchStart > generationGuard && switchEnd > switchStart,
  "Account switching must occur only after MFA verification and the current-event generation guard.");

const switchBlock = listener.slice(switchStart, switchEnd);
const requiredOrder = [
  "clearJournalPhotoUrlCacheForUser(currentUser.id);",
  "stopGROnoteIdleProtection();",
  "currentUser = null;",
  "resetFloraAccountStateForSignedOut();"
];
let previous = -1;
for (const requirement of requiredOrder) {
  const index = switchBlock.indexOf(requirement);
  assert.ok(index > previous, "Account-switch cleanup must perform this step in order: " + requirement);
  previous = index;
}

const resetStart = app.indexOf("function resetFloraAccountStateForSignedOut()");
const resetEnd = app.indexOf("\n        let appSettings", resetStart);
assert.ok(resetStart >= 0 && resetEnd > resetStart, "Signed-out account reset helper must exist.");
const reset = app.slice(resetStart, resetEnd);
assert.ok(reset.includes("plants = [];"), "Switching accounts must clear the previous gardener's in-memory plants.");
assert.ok(reset.includes("plantLocations = [];"), "Switching accounts must clear the previous gardener's in-memory locations.");
assert.ok(reset.includes("renderPlants();"), "The cleared garden must be rendered before new account data loads.");
assert.ok(reset.includes("renderMyPlantLibrary();"), "The previous gardener's personal plant library must be cleared.");

const assignment = listener.indexOf("currentUser = session.user;", switchEnd);
const activate = listener.indexOf("activateFloraAccountStorage(currentUser.id)", assignment);
const cloudLoad = listener.indexOf("const plantsTask = fetchPlantsFromCloudOrLocal()", activate);
assert.ok(assignment >= 0 && activate > assignment && cloudLoad > activate,
  "The new account's local namespace must be activated before its cloud garden is loaded.");
assert.ok(listener.includes("if (restoreGeneration !== floraAuthRestoreGeneration || currentUser?.id !== restoringUserId) return"),
  "A stale prior-account cloud response must not repaint the newly active account.");

console.log("Auth account-switch isolation audit passed: MFA first, stale-event guard, previous account cache and UI cleanup, new namespace activation and guarded cloud reload.");
