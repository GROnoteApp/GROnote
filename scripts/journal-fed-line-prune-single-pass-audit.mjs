import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("const journalNoteLines = String(journalNotes || '').split(/\\r?\\n/);");
const end = app.indexOf("if (eachPlantFedLine)", start);
assert.ok(start >= 0 && end > start, "Watering-can per-plant feed line cleanup must exist.");
const block = app.slice(start, end);
for (const expected of [
  "let retainedJournalLineCount = 0;",
  "for (let lineIndex = 0; lineIndex < journalNoteLines.length; lineIndex++) {",
  "if (/^\\s*Each plant fed with:/i.test(line)) continue;",
  "journalNoteLines[retainedJournalLineCount++] = line;",
  "journalNoteLines.length = retainedJournalLineCount;",
  "journalNotes = journalNoteLines.join('\\n').trim();"
]) {
  assert.ok(block.includes(expected), "Per-plant feed line cleanup must preserve: " + expected);
}
assert.ok(!block.includes(".filter(") && !block.includes(".map("),
  "Per-plant feed line cleanup must not allocate a second filtered or mapped array.");

function removePerPlantFeedLines(source) {
  const lines = String(source || "").split(/\r?\n/);
  let retained = 0;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^\s*Each plant fed with:/i.test(line)) continue;
    lines[retained++] = line;
  }
  lines.length = retained;
  return lines.join("\n").trim();
}
const fixtures = [
  { source:"Feed notes\nEach plant fed with: 5 ml\nOther detail\nEach plant fed with: 8 ml", expected:"Feed notes\nOther detail" },
  { source:"First\n\nEach plant fed with: 5 ml\n\nLast", expected:"First\n\n\nLast" },
  { source:"Each plant fed with: 5 ml", expected:"" },
  { source:"No per-plant line\nKeep this", expected:"No per-plant line\nKeep this" },
  { source:"", expected:"" }
];
for (const fixture of fixtures) assert.equal(removePerPlantFeedLines(fixture.source), fixture.expected);
console.log("Per-plant feed summary lines are removed in one direct pass while preserving other journal text.");
