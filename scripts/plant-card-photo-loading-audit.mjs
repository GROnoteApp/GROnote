import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("const cardMarkup =");
const end = app.indexOf("// The Compost bin", start);
assert.ok(start >= 0 && end > start, "Plant card markup must remain discoverable.");
const card = app.slice(start, end);
assert.match(card, /data-plant-photo-fallback="true"[^>]*loading="lazy"/,
  "Plant photos must load lazily so off-screen cards do not compete with visible content.");
assert.match(card, /loading="lazy"[^>]*decoding="async"/,
  "Plant photos must decode asynchronously.");
assert.match(card, /decoding="async"[^>]*width="64" height="64"/,
  "Plant photos must reserve their square thumbnail dimensions before loading.");
console.log("Plant card photo loading audit passed.");
