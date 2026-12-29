import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('async function ensureSupabaseSdk() {');
const end = app.indexOf('// Initialize Supabase Client using the shared app configuration.', start);
assert.ok(start >= 0 && end > start, 'The Supabase SDK loader must exist.');
const loader = app.slice(start, end);
assert.ok(app.includes('let floraSupabaseSdkLoadPromise = null;'),
  'The SDK loader must retain one shared in-flight promise.');
assert.ok(loader.includes('if (floraSupabaseSdkLoadPromise) return floraSupabaseSdkLoadPromise;'),
  'Concurrent callers must reuse the in-flight SDK request.');
assert.ok(loader.includes('floraSupabaseSdkLoadPromise = pendingLoad;') &&
  loader.includes('if (floraSupabaseSdkLoadPromise === pendingLoad) floraSupabaseSdkLoadPromise = null;'),
  'The shared promise must be released after completion without clearing a newer request.');
assert.equal((loader.match(/loadScript\('\.\/vendor\/supabase-sdk\.js\?v=2\.120\.0'\)/g) || []).length, 1,
  'The pinned same-origin SDK asset must be requested through one shared load path.');
assert.ok(loader.includes("script.remove();") && loader.includes("reject(new Error('Supabase SDK script failed to load'))"),
  'A failed SDK request must still remove its failed script element and reject.');
console.log('Supabase SDK startup shares concurrent loads and safely releases the in-flight promise.');
