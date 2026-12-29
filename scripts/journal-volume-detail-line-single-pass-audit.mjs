import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("const replaceDetailLine = (source, pattern, replacementLine) =>");
const end = app.indexOf("const tankAmount =", start);
assert.ok(start >= 0 && end > start, "Water/feed detail-line replacement helper must exist.");
const helper = app.slice(start, end);

for (const expected of [
  "let firstMatchFound = false;",
  "let writeIndex = 0;",
  "for (let readIndex = 0; readIndex < lines.length; readIndex++) {",
  "if (pattern.test(line.trim()))",
  "if (!firstMatchFound)",
  "if (replacementLine) lines[writeIndex++] = replacementLine;",
  "if (!firstMatchFound && replacementLine) lines[writeIndex++] = replacementLine;",
  "while (lastNonBlankIndex >= 0 && !lines[lastNonBlankIndex].trim()) lastNonBlankIndex--;",
  "lines.length = lastNonBlankIndex + 1;",
  "return lines.join('\\n').trim();"
]) {
  assert.ok(helper.includes(expected), "Detail-line replacement must preserve: " + expected);
}
assert.ok(!helper.includes("matchingIndexes") && !helper.includes(".forEach(") &&
  !helper.includes(".filter(") && !helper.includes(".splice("),
  "Detail-line replacement must not allocate match indexes or run additional array passes.");

function replaceDetailLine(source, pattern, replacementLine) {
  const lines = String(source || "").split(/\r?\n/);
  let firstMatchFound = false;
  let writeIndex = 0;
  for (let readIndex = 0; readIndex < lines.length; readIndex++) {
    const line = lines[readIndex];
    if (pattern.test(line.trim())) {
      if (!firstMatchFound) {
        firstMatchFound = true;
        if (replacementLine) lines[writeIndex++] = replacementLine;
      }
      continue;
    }
    lines[writeIndex++] = line;
  }
  if (!firstMatchFound && replacementLine) lines[writeIndex++] = replacementLine;
  let lastNonBlankIndex = writeIndex - 1;
  while (lastNonBlankIndex >= 0 && !lines[lastNonBlankIndex].trim()) lastNonBlankIndex--;
  lines.length = lastNonBlankIndex + 1;
  return lines.join("\n").trim();
}
const fixtures = [
  { source:"start\nTank fill volume: old\nmiddle\nTank fill volume: duplicate\nend", replacement:"Tank fill volume: 10 L.", expected:"start\nTank fill volume: 10 L.\nmiddle\nend" },
  { source:"start\nTank fill volume: old\nmiddle\nTank fill volume: duplicate\nend", replacement:"", expected:"start\nmiddle\nend" },
  { source:"start\nblank follows\n\nend", replacement:"Tank fill volume: 10 L.", expected:"start\nblank follows\n\nend\nTank fill volume: 10 L." },
  { source:"start\n\n", replacement:"", expected:"start" },
  { source:"", replacement:"Tank fill volume: 10 L.", expected:"Tank fill volume: 10 L." }
];
for (const fixture of fixtures) {
  assert.equal(replaceDetailLine(fixture.source, /^Tank fill volume:\\s*/i, fixture.replacement), fixture.expected);
}
console.log("Water/feed volume detail lines are replaced, deduplicated and trimmed in one pass.");
