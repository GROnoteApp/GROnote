import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("if (editId) {", app.indexOf("enteringCuttingOutcome"));
const end = app.indexOf("existingLog.date = date;", start);
assert.ok(start >= 0 && end > start, "Journal log edit lookup must exist.");
const block = app.slice(start, end + "existingLog.date = date;".length);

for (const expected of [
  "let existingLog = null;",
  "let matchingLogCount = 0;",
  "for (const entry of plant.logs) {",
  "if (String(entry.id || '') !== String(editId)) continue;",
  "matchingLogCount++;",
  "if (matchingLogCount > 1) break;",
  "existingLog = entry;",
  "if (matchingLogCount !== 1)"
]) {
  assert.ok(block.includes(expected), "Journal log edit must preserve unique-target validation: " + expected);
}
assert.ok(!block.includes("plant.logs.filter(") && !block.includes("const matchingLogs"),
  "Journal log editing must not allocate a filtered copy to identify its target.");
assert.ok(block.indexOf("if (matchingLogCount !== 1)") < block.indexOf("existingLog.date = date;"),
  "The unique-match guard must run before any journal log mutation.");

const fixtures = [
  { logs: [{ id: "a" }, { id: "b" }], editId: "b", count: 1, selected: "b" },
  { logs: [{ id: "a" }, { id: "b" }, { id: "b" }], editId: "b", count: 2, selected: "b" },
  { logs: [{ id: "" }, { id: "b" }], editId: "", count: 1, selected: "" },
  { logs: [{ id: "a" }], editId: "missing", count: 0, selected: null }
];
for (const fixture of fixtures) {
  let count = 0, selected = null;
  for (const entry of fixture.logs) {
    if (String(entry.id || '') !== String(fixture.editId)) continue;
    count++;
    if (count > 1) break;
    selected = entry;
  }
  assert.equal(count, fixture.count);
  assert.equal(selected?.id ?? null, fixture.selected);
}
console.log("Journal log edits identify exactly one matching entry in a direct pass.");
