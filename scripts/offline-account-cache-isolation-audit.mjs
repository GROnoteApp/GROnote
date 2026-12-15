import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const accountStart = app.indexOf("function floraAccountStorageKey(");
const accountEnd = app.indexOf("function resetFloraAccountStateForSignedOut()", accountStart);
assert.ok(accountStart >= 0 && accountEnd > accountStart, "Account-scoped local storage helpers must exist.");
const accountStorage = app.slice(accountStart, accountEnd);

assert.ok(accountStorage.includes("function floraAccountStorageKey(key, userId = currentUser?.id)"),
  "Account preferences must use the authenticated user's namespace.");
assert.ok(accountStorage.includes("key + '_' + userId"),
  "Account storage keys must be suffixed with the user ID.");
assert.ok(accountStorage.includes("const mayAdoptLegacy = previousUserId === userId"),
  "Unscoped legacy preferences may be adopted only by the previously recorded owner.");
assert.ok(accountStorage.includes("const legacy = mayAdoptLegacy ? localStorage.getItem(key) : null"),
  "Ambiguous legacy preferences must never be copied into a different account.");
assert.ok(accountStorage.includes("localStorage.setItem(scopedKey, legacy !== null ? legacy : defaults[key])"),
  "A new account must receive its own scoped value or a safe default.");
assert.ok(accountStorage.includes("localStorage.setItem('flora_last_user_id'"),
  "The last-owner marker must be updated only after successful account data loading, not during activation." ) === false,
  "Account activation must not prematurely claim ownership of legacy cache data.");

// Plant data must be written to the signed-in user's own cache. The legacy
// unscoped cache is retained only for local-only use and guarded reads.
const plantCacheStart = app.indexOf("function floraUserStorageKey(");
const plantCacheEnd = app.indexOf("function markFloraSyncPending(", plantCacheStart);
assert.ok(plantCacheStart >= 0 && plantCacheEnd > plantCacheStart, "Plant cache and offline queue helpers must exist.");
const cache = app.slice(plantCacheStart, plantCacheEnd);
assert.ok(cache.includes("base + '_' + userId"), "Offline plant/queue keys must be user-scoped.");
assert.ok(cache.includes("localStorage.setItem(floraUserStorageKey('flora_plants_user', currentUser.id), serialized)"),
  "Authenticated plant data must be written only to the account-specific cache.");
assert.ok(cache.includes("localStorage.setItem('flora_plants', serialized)"),
  "The shared legacy plant key may be written only in the signed-out/local-only branch.");
assert.ok(cache.includes("if (legacyQueue.userId === currentUser.id)"),
  "Legacy offline work may be migrated only when its recorded owner matches the signed-in user.");
assert.ok(cache.includes("localStorage.setItem(scopedKey, JSON.stringify(legacyQueue))"),
  "A matching legacy queue must be copied to the authenticated user's scoped queue.");
assert.ok(cache.includes("return {};"),
  "Legacy queue data belonging to a different or unknown account must be ignored.");
assert.ok(cache.includes("queue.userId = currentUser?.id || queue.userId || localStorage.getItem('flora_last_user_id') || null"),
  "Offline edits must retain their original owner even if the user is currently signed out.");

// Sync replay is pinned to one Auth user and one Supabase client for its whole
// lifetime; mismatched queues fail closed and all writes/deletes are owner-scoped.
const syncStart = app.indexOf("async function syncPendingFloraChanges()");
const syncEnd = app.indexOf("window.addEventListener('online'", syncStart);
assert.ok(syncStart >= 0 && syncEnd > syncStart, "Offline sync replay handler must exist.");
const sync = app.slice(syncStart, syncEnd);
assert.ok(sync.includes("if (!navigator.onLine || !supabaseClient || !currentUser) return false"),
  "Offline sync must not run without an authenticated online session.");
assert.ok(sync.includes("const requestedUserId = currentUser.id;\n            const requestedClient = supabaseClient"),
  "Sync must pin the original user and client before asynchronous operations.");
assert.ok(sync.includes("currentUser.id !== requestedUserId || supabaseClient !== requestedClient"),
  "Every asynchronous sync phase must reject account or client changes.");
assert.ok(sync.includes("if (!queue.userId)"), "Unknown-owner pending work must not sync.");
assert.ok(sync.includes("if (queue.userId !== requestedUserId)"), "A different user's queue must not sync.");
assert.ok(sync.includes("localStorage.getItem(floraUserStorageKey('flora_plants_user', requestedUserId))"),
  "Sync must load the pinned user's plant cache only.");
assert.ok(sync.includes("requestedClient.from('plants').upsert({\n                        id: plant.id, user_id: requestedUserId"),
  "Plant upserts must assign the pinned user ID.");
assert.ok(sync.includes("requestedClient.from('plant_logs').upsert({\n                            id: log.id, plant_id: plant.id, user_id: requestedUserId"),
  "Growth-log upserts must assign the pinned user ID.");
assert.ok(sync.includes(".delete().eq('log_id', String(logId)).eq('user_id', requestedUserId)"),
  "Feed reminder deletions must be scoped to the pinned user.");
assert.ok(sync.includes(".delete().eq('id', logId).eq('user_id', requestedUserId)"),
  "Growth-log deletions must be scoped to the pinned user.");
assert.ok(sync.includes(".delete().eq('plant_id', plantId).eq('user_id', requestedUserId)"),
  "Plant-log deletions must be scoped to the pinned user.");
assert.ok(sync.includes(".delete().eq('id', plantId).eq('user_id', requestedUserId)"),
  "Plant deletions must be scoped to the pinned user.");
assert.ok(sync.includes("queue.userId && queue.userId !== requestedUserId"),
  "The queue owner must be revalidated after asynchronous sync work.");
assert.ok(sync.includes("saveFloraSyncQueue({\n                    dirty: false, plantsDirty: false, userId: requestedUserId"),
  "Only the matching account's successful sync may clear its queue.");
assert.ok(sync.includes("if (currentUser?.id === requestedUserId && supabaseClient === requestedClient)"),
  "A failed old-account sync must not overwrite the new account's queue or status.");

// Cloud reads must use the authenticated owner and must never fall back to an
// unscoped legacy cache without a matching last-owner marker.
const fetchStart = app.indexOf("async function fetchPlantsFromCloudOrLocal()");
const fetchEnd = app.indexOf("async function fetchPlantLocationsFromCloudOrLocal()", fetchStart);
assert.ok(fetchStart >= 0 && fetchEnd > fetchStart, "Cloud plant loader must exist.");
const fetchPlants = app.slice(fetchStart, fetchEnd);
assert.ok(fetchPlants.includes("if (isFloraInviteFlow)"), "Account setup routes must avoid garden cache reads.");
assert.ok(fetchPlants.includes("const requestedUserId = currentUser.id"),
  "Cloud plant loading must pin the authenticated user.");
assert.ok(fetchPlants.includes(".from('plants')\n                        .select('*')\n                        .eq('user_id', requestedUserId)"),
  "Cloud plant reads must filter by the authenticated owner.");
assert.ok(fetchPlants.includes("if (localStorage.getItem('flora_last_user_id') === requestedUserId)"),
  "The legacy plant cache may be read only for its explicitly recorded owner.");
assert.ok(fetchPlants.includes("pending.userId === requestedUserId"),
  "Pending local changes may be merged only when their owner matches.");
assert.ok(fetchPlants.includes("if (!currentUser || currentUser.id !== requestedUserId) return"),
  "A stale account's cloud response must not update the active garden.");
assert.ok(fetchPlants.includes("saveLocalPlantsForCurrentUser(plants)"),
  "Merged garden records must be persisted through the account-scoped cache helper.");

console.log("Offline account cache isolation audit passed: scoped preferences/plants/queues, same-owner legacy migration, owner-pinned sync, user-filtered cloud reads and stale-account response rejection.");
