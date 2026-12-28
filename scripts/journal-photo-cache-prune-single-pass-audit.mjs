import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("// Reuse one key snapshot to expire old entries and enforce the cache cap.");
const end = app.indexOf("localStorage.setItem(JOURNAL_PHOTO_URL_CACHE_KEY", start);
assert.ok(start >= 0 && end > start, "Signed URL cache pruning block must exist.");
const block = app.slice(start, end);
assert.ok(block.includes("const keys = Object.keys(cache);") &&
  block.includes("for (let index = 0; index < keys.length; index++) {") &&
  block.includes("keys[activeKeyCount++] = key;") &&
  block.includes("keys.length = activeKeyCount;"),
  "Expiry pruning must compact a single key snapshot in place.");
assert.ok(block.includes("if (!cacheIdRetained) keys.push(cacheId);") &&
  block.includes("keys.sort((a, b) => Number(cache[a]?.expiresAt || 0) - Number(cache[b]?.expiresAt || 0));") &&
  block.includes("const excessKeyCount = keys.length - 500;") &&
  block.includes("delete cache[keys[index]];"),
  "The refreshed key must be retained and the earliest-expiring entries evicted directly.");
assert.equal((block.match(/Object\\.keys\\(cache\\)/g) || []).length, 1,
  "Cache refresh must enumerate cache keys exactly once.");
assert.ok(!block.includes(".slice(") && !block.includes(".forEach("),
  "Cache refresh must not allocate a slice array or use callback iteration.");

function optimized(cacheInput, cacheId, now, signedUrl, ttl) {
  const cache = { ...cacheInput };
  const keys = Object.keys(cache);
  let activeKeyCount = 0;
  let cacheIdRetained = false;
  for (let index = 0; index < keys.length; index++) {
    const key = keys[index];
    if (!cache[key] || Number(cache[key].expiresAt) <= now) {
      delete cache[key];
      continue;
    }
    keys[activeKeyCount++] = key;
    if (key === cacheId) cacheIdRetained = true;
  }
  keys.length = activeKeyCount;
  cache[cacheId] = { url: signedUrl, expiresAt: now + ttl };
  if (!cacheIdRetained) keys.push(cacheId);
  if (keys.length > 500) {
    keys.sort((a, b) => Number(cache[a]?.expiresAt || 0) - Number(cache[b]?.expiresAt || 0));
    const excessKeyCount = keys.length - 500;
    for (let index = 0; index < excessKeyCount; index++) delete cache[keys[index]];
  }
  return cache;
}
function legacy(cacheInput, cacheId, now, signedUrl, ttl) {
  const cache = { ...cacheInput };
  Object.keys(cache).forEach(key => {
    if (!cache[key] || Number(cache[key].expiresAt) <= now) delete cache[key];
  });
  cache[cacheId] = { url: signedUrl, expiresAt: now + ttl };
  const keys = Object.keys(cache);
  if (keys.length > 500) {
    keys.sort((a, b) => Number(cache[a]?.expiresAt || 0) - Number(cache[b]?.expiresAt || 0));
    keys.slice(0, keys.length - 500).forEach(key => delete cache[key]);
  }
  return cache;
}
const fixtures = [
  { cache: { old:{url:"old",expiresAt:99}, valid:{url:"valid",expiresAt:500}, current:{url:"current",expiresAt:700} }, id:"new", now:100 },
  { cache: { old:{url:"old",expiresAt:99}, current:{url:"current",expiresAt:700} }, id:"current", now:100 },
  { cache: { expired:{url:"expired",expiresAt:100}, current:{url:"current",expiresAt:700} }, id:"expired", now:100 },
  { cache: { invalid:null, missing:{}, future:{url:"future",expiresAt:1000} }, id:"added", now:100 },
  { cache: Object.fromEntries(Array.from({length:505},(_,i)=>["photo-"+i,{url:"u"+i,expiresAt:200+i}])), id:"photo-250", now:100 },
  { cache: Object.fromEntries(Array.from({length:503},(_,i)=>["photo-"+i,{url:"u"+i,expiresAt:i<4?50:200+i}])), id:"new-photo", now:100 }
];
for (const fixture of fixtures) {
  assert.deepEqual(
    optimized(fixture.cache, fixture.id, fixture.now, "fresh-url", 3600),
    legacy(fixture.cache, fixture.id, fixture.now, "fresh-url", 3600)
  );
}
console.log("Journal photo URL cache pruning reuses one key snapshot and preserves expiry and 500-entry eviction behavior.");
