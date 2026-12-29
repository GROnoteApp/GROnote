import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const start = source.indexOf("function getJournalTankFillDisplay(log) {");
const end = source.indexOf("function formatGrowthLogText(text, type)", start);
assert.ok(start >= 0 && end > start, "Journal tank-fill display formatter must exist.");
const block = source.slice(start, end);

for (const expected of [
  "if (logType === 'feed')",
  "const pattern = /^\\s*Tank fill volume:",
  "if (logType === 'water')",
  "const pattern = /^\\s*(?:Watering can filled with|Filled tank with)",
  "for (const line of lines)",
  "match = line.match(pattern);",
  "if (match) break;",
  "escapeHtml(match[1] + ' ' + match[2])",
  "if (!match) return '';"
]) {
  assert.ok(block.includes(expected), "Tank-fill line scan must preserve: " + expected);
}
assert.equal((block.match(/for \(const line of lines\)/g) || []).length, 2,
  "Feed and water tank-fill matching must each scan lines directly.");
assert.ok(!block.includes("lines.map(") && !block.includes(".find(Boolean)"),
  "Tank-fill parsing must not allocate mapped match arrays.");
console.log("Journal tank-fill direct line-scan audit passed.");
