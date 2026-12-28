import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("const JOURNAL_PHOTO_BUCKET =");
const end = app.indexOf("// Keep each gardener's offline queue", start);
assert.ok(start >= 0 && end > start, "Journal photo storage helpers must exist.");
const storage = app.slice(start, end);

// Private signed URLs must be short-lived, refreshed early and cached only
// within the matching Supabase project and authenticated account namespace.
assert.ok(storage.includes("const JOURNAL_PHOTO_BUCKET = 'journal-photos'"));
assert.ok(storage.includes("const JOURNAL_PHOTO_SIGNED_URL_TTL = 60 * 60"),
  "Signed journal photo URLs must have a one-hour maximum lifetime.");
assert.ok(storage.includes("const JOURNAL_PHOTO_URL_REFRESH_BUFFER = 15 * 60 * 1000"),
  "Signed URLs must be refreshed before their expiry.");
assert.ok(storage.includes("[appSettings.supabaseUrl || '', currentUser?.id || 'signed-out', path].join('|')"),
  "Signed URL cache keys must be isolated by project, user and object path.");
assert.ok(storage.includes("[appSettings.supabaseUrl || '', userId, ''].join('|')"),
  "Per-user cache deletion must use an exact account/project prefix.");
assert.ok(storage.includes("Number(cached.expiresAt) > now + JOURNAL_PHOTO_URL_REFRESH_BUFFER"),
  "Expired or near-expiry cached URLs must not be reused.");
assert.ok(storage.includes("if (journalPhotoUrlRequests.has(cacheId)) return journalPhotoUrlRequests.get(cacheId)"),
  "Concurrent requests for the same account/object must be coalesced.");
assert.ok(storage.includes("createSignedUrl(path, JOURNAL_PHOTO_SIGNED_URL_TTL)"),
  "Signed URLs must be requested with the bounded TTL.");
assert.ok(storage.includes("if (!currentUser || currentUser.id !== requestedUserId || supabaseClient !== requestedClient) return ''"),
  "A request from a previous account/client must not return or cache its signed URL.");
assert.ok(storage.includes("expiresAt: now + JOURNAL_PHOTO_SIGNED_URL_TTL * 1000"),
  "The local cache expiry must not exceed the requested signed URL lifetime.");
assert.ok(storage.includes("if (keys.length > 500)"),
  "The local signed URL cache must have a finite entry cap.");
assert.ok(storage.includes("const keys = Object.keys(cache);") &&
  storage.includes("for (let index = 0; index < keys.length; index++) {") &&
  storage.includes("keys[activeKeyCount++] = key;") &&
  storage.includes("keys.length = activeKeyCount;"),
  "Cache expiry pruning must compact one key snapshot in place.");
assert.ok(storage.includes("if (!cacheIdRetained) keys.push(cacheId);") &&
  storage.includes("const excessKeyCount = keys.length - 500;") &&
  storage.includes("for (let index = 0; index < excessKeyCount; index++) {") &&
  storage.includes("delete cache[keys[index]];"),
  "The refreshed key must be included and earliest-expiring entries must be evicted without a slice array.");
assert.equal((storage.match(/Object\.keys\(cache\)/g) || []).length, 2,
  "The signed URL cache should use one key snapshot for expiry and capacity pruning, plus the separate account-clear helper.");
assert.ok(!storage.includes("keys.slice(0, keys.length - 500)"),
  "Cache capacity pruning must not allocate a slice array.");
assert.ok(storage.includes("if (!cache[key] || Number(cache[key].expiresAt) <= now) {") &&
  storage.includes("delete cache[key];") &&
  storage.includes("continue;"),
  "Expired entries must be removed during cache refresh.");
assert.ok(storage.includes("if (journalPhotoUrlRequests.get(cacheId) === request) journalPhotoUrlRequests.delete(cacheId)"),
  "Only the matching completed request may clear the coalescing entry.");

// Local sign-out and idle expiry must clear the departing account's signed URL
// cache before the browser session is reset.
assert.ok(app.includes("clearJournalPhotoUrlCacheForUser(requestedUserId);\n            try {\n                await requestedClient.auth.signOut({ scope: 'local' })"),
  "Idle-session expiry must clear the current account's signed URL cache before sign-out.");
assert.ok(app.includes("clearJournalPhotoUrlCacheForUser(currentUser?.id);\n            ++floraAuthRestoreGeneration;\n            currentUser = null"),
  "Manual sign-out must clear the departing account's signed URL cache before account state is reset.");

// Uploads must accept only valid JPEG data URLs, use the account pinned at
// request start, and verify that the same account/client remains active after
// the asynchronous Storage write.
assert.ok(storage.includes("const match = /^data:image\\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(dataUrl || ''))"),
  "Photo uploads must accept only the expected base64 JPEG data URL format.");
assert.ok(storage.includes("if (!match) throw new Error('Only a valid compressed JPEG photo can be uploaded.')"),
  "Invalid or alternate image MIME data must be rejected.");
assert.ok(storage.includes("const requestedUserId = currentUser?.id;\n            const requestedClient = supabaseClient;\n            if (!requestedClient || !requestedUserId)"),
  "Uploads must pin the authenticated user and Supabase client before asynchronous work.");
assert.ok(storage.includes("const path = requestedUserId + '/' + plantId + '/' + logId + '/' + index + '.jpg'"),
  "Uploaded photo paths must be rooted in the pinned authenticated user's namespace.");
assert.ok(storage.includes("contentType: 'image/jpeg',\n                upsert: true"),
  "Uploads must declare the validated JPEG content type.");
assert.ok(storage.includes("if (!currentUser || currentUser.id !== requestedUserId || supabaseClient !== requestedClient) {\n                throw new Error('The signed-in account changed during the photo upload.')"),
  "A cross-account transition during upload must be detected.");
assert.ok(storage.includes("clearJournalPhotoUrlCache(path);\n            return path;"),
  "Overwriting an image must invalidate its previous signed URL.");

// Deletion is constrained to paths rooted in the requested user's folder;
// data/blob URLs and duplicate object paths must never reach Storage.remove.
const deletionStart = app.indexOf("async function deleteJournalPhotoFiles");
const deletionEnd = app.indexOf("async function deletePlantFromCloud", deletionStart);
assert.ok(deletionStart >= 0 && deletionEnd > deletionStart, "Journal photo deletion helper must exist.");
const deletion = app.slice(deletionStart, deletionEnd);
assert.ok(deletion.includes("new Set((Array.isArray(paths) ? paths : []).filter(path =>"),
  "Deletion must accept only a normalized array of unique object paths.");
assert.ok(deletion.includes("path.startsWith(requestedUserId + '/')"),
  "Deletion must reject objects outside the requested user's Storage folder.");
assert.ok(deletion.includes("!path.startsWith('data:') &&\n                !path.startsWith('blob:')"),
  "Deletion must reject local data and blob URLs.");
assert.ok(deletion.includes("requestedClient.storage.from(JOURNAL_PHOTO_BUCKET).remove(safePaths)"),
  "Only validated owner-scoped object paths may be removed.");
assert.ok(deletion.includes("safePaths.forEach(clearJournalPhotoUrlCache)"),
  "Successful deletion must invalidate cached signed URLs.");

console.log("Journal photo signed-URL lifecycle audit passed: one-hour TTL, early refresh, account/project isolation, sign-out cleanup, async race protection, JPEG-only upload and owner-scoped deletion.");
