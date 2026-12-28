import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function clearJournalPhotoUrlCacheForUser(userId) {");
const end = app.indexOf("function getJournalPhotoUrlCacheId(path)", start);
assert.ok(start >= 0 && end > start, "Per-user journal photo cache cleanup helper must exist.");
const helper = app.slice(start, end);
assert.ok(helper.includes("for (const key in cache) {") &&
  helper.includes("Object.prototype.hasOwnProperty.call(cache, key)") &&
  helper.includes("if (key.startsWith(accountPrefix)) delete cache[key];"),
  "Per-user cache cleanup must directly iterate own keys and remove only the exact account/project prefix.");
assert.ok(!helper.includes("Object.keys(cache)") && !helper.includes(".forEach("),
  "Per-user cache cleanup must not allocate an Object.keys array or use callback iteration.");
assert.ok(helper.includes("localStorage.setItem(JOURNAL_PHOTO_URL_CACHE_KEY, JSON.stringify(cache));"),
  "The pruned cache must still be persisted.");

function optimized(cache, prefix) {
  for (const key in cache) {
    if (!Object.prototype.hasOwnProperty.call(cache, key)) continue;
    if (key.startsWith(prefix)) delete cache[key];
  }
  return cache;
}
function legacy(cache, prefix) {
  Object.keys(cache).forEach(key => {
    if (key.startsWith(prefix)) delete cache[key];
  });
  return cache;
}
const prefix = "https://project.example|user-one|";
const input = Object.create({ [prefix + "inherited.jpg"]: { url: "inherited" } });
Object.defineProperties(input, {
  [prefix + "plant-a/photo.jpg"]: { value: { url: "private-a" }, enumerable: true, configurable: true },
  [prefix + "plant-b/photo.jpg"]: { value: { url: "private-b" }, enumerable: true, configurable: true },
  ["https://project.example|user-two|plant/photo.jpg"]: { value: { url: "other-user" }, enumerable: true, configurable: true },
  ["https://other-project.example|user-one|plant/photo.jpg"]: { value: { url: "other-project" }, enumerable: true, configurable: true },
  ["unscoped-entry"]: { value: { url: "unscoped" }, enumerable: true, configurable: true }
});
const optimizedCache = Object.create(Object.getPrototypeOf(input));
Object.defineProperties(optimizedCache, Object.getOwnPropertyDescriptors(input));
const legacyCache = Object.create(Object.getPrototypeOf(input));
Object.defineProperties(legacyCache, Object.getOwnPropertyDescriptors(input));
optimized(optimizedCache, prefix);
legacy(legacyCache, prefix);
assert.deepEqual(Object.keys(optimizedCache).sort(), Object.keys(legacyCache).sort());
for (const key of Object.keys(legacyCache)) assert.deepEqual(optimizedCache[key], legacyCache[key]);
assert.equal(Object.prototype.hasOwnProperty.call(optimizedCache, prefix + "plant-a/photo.jpg"), false);
assert.equal(Object.prototype.hasOwnProperty.call(optimizedCache, "https://project.example|user-two|plant/photo.jpg"), true);
assert.equal(Object.prototype.hasOwnProperty.call(optimizedCache, "https://other-project.example|user-one|plant/photo.jpg"), true);
assert.equal(Object.prototype.hasOwnProperty.call(optimizedCache, "unscoped-entry"), true);
assert.equal(optimizedCache[prefix + "inherited.jpg"].url, "inherited");
console.log("Per-user journal photo cache cleanup directly iterates own keys and preserves other accounts and projects.");
