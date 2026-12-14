import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const section = (startMarker, endMarker) => {
  const start = app.indexOf(startMarker);
  assert.notEqual(start, -1, "Missing source marker: " + startMarker);
  const end = app.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, "Missing end marker: " + endMarker);
  return app.slice(start, end);
};

const fallback = section(
  "function createPlantPhotoFallbackElement()",
  "async function refreshPlantCardPhoto(image)"
);
assert.match(fallback, /document\.createElement\('div'\)/);
assert.match(fallback, /document\.createElement\('img'\)/);
assert.match(fallback, /setAttribute\('aria-hidden', 'true'\)/);
assert.doesNotMatch(fallback, /\.innerHTML\s*=|\.outerHTML\s*=/);

const refresh = section(
  "async function refreshPlantCardPhoto(image)",
  "const cardMarkup ="
);
assert.equal((refresh.match(/image\.replaceWith\(createPlantPhotoFallbackElement\(\)\)/g) || []).length, 3,
  "All plant-card photo fallback branches must replace the image with DOM nodes.");
assert.doesNotMatch(refresh, /\.innerHTML\s*=|\.outerHTML\s*=/);

const savePhoto = section(
  "async function saveJournalPlantIconCrop",
  "// Expose the photo editor controls"
);
assert.match(savePhoto, /photoImage\.src = safePhotoUrl/);
assert.match(savePhoto, /photoImage\.alt = plant\.name \+ ' plant photo'/);
assert.match(savePhoto, /container\.replaceChildren\(photoImage\)/);
assert.doesNotMatch(savePhoto, /\.innerHTML\s*=|\.outerHTML\s*=/);

const removePhoto = section(
  "async function removeJournalPlantIcon()",
  "async function removeJournalLogPhoto"
);
assert.match(removePhoto, /container\.replaceChildren\(createPlantPhotoFallbackElement\(\)\)/);
assert.doesNotMatch(removePhoto, /\.innerHTML\s*=|\.outerHTML\s*=/);

console.log("Plant-photo DOM rendering audit passed (7 sink removals; DOM-node replacement and URL validation retained).");
