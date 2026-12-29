import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const start = source.indexOf("const setupDetails = [];", source.indexOf("const sharedLocationDetails ="));
const end = source.indexOf("setupSection.classList.toggle('hidden', !sharedLocationDetails);", start);
assert.ok(start >= 0 && end > start, "Journal location setup formatter must exist.");
const block = source.slice(start, end);

for (const expected of [
  "const setupDetails = [];",
  "for (const detail of sharedLocationDetails.split(/\\\\r?\\\\n|\\s*[;•]\\s*/))",
  "const trimmedDetail = detail.trim();",
  "if (trimmedDetail) setupDetails.push(trimmedDetail);",
  "setupText.textContent = setupDetails.join('\\\\n');"
]) {
  assert.ok(block.includes(expected), "Journal location setup formatting must preserve: " + expected);
}
assert.ok(!block.includes(".map(") && !block.includes(".filter("),
  "Journal location setup formatting must not allocate mapped and filtered intermediate arrays.");
console.log("Journal location setup direct-format audit passed.");
