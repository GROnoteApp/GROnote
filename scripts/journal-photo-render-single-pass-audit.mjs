import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const start = source.indexOf("function renderJournalLogPhotos(log, plantId, originalIndex) {");
const end = source.indexOf("\n        function toggleJournalLocationMenu()", start);
assert.ok(start >= 0 && end > start, "Journal photo rendering function must remain available.");
const block = source.slice(start, end);

for (const expected of [
  "const photos = [];",
  "for (let photoIndex = 0; photoIndex < log.photos.length; photoIndex++)",
  "const photoUrl = safeJournalPhotoUrl(log.photos[photoIndex]);",
  "if (!photoUrl) continue;",
  "photos.push(",
  "data-photo-index=\"' + photoIndex + '\"",
  "return photos.length ? '<div class=\"flex flex-wrap gap-2 pt-2\">' + photos.join('') + '</div>' : '';"
]) {
  assert.ok(block.includes(expected), "Missing single-pass journal photo rendering requirement: " + expected);
}
assert.ok(!block.includes("log.photos.map(") && !block.includes(".filter(Boolean)"),
  "Journal photo rendering must not allocate an intermediate mapped array and filtered array.");
assert.ok(block.includes("photoIndex + 1"),
  "Visible photo numbering and accessible labels must retain the original photo index.");
console.log("Journal photo rendering single-pass audit passed.");
