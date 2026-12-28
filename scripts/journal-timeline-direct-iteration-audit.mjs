import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderJournalLogs(p) {");
const end = app.indexOf("document.addEventListener('click', (event) => {", start);
assert.ok(start >= 0 && end > start, "Journal log renderer must exist.");
const renderer = app.slice(start, end);
const loopStart = renderer.indexOf("for (let originalIndex = 0; originalIndex < p.logs.length; originalIndex++) {");
const sortStart = renderer.indexOf("timelineLogs.sort(", loopStart);
assert.ok(loopStart >= 0 && sortStart > loopStart, "Timeline preparation must use indexed direct iteration before sorting.");
const preparation = renderer.slice(loopStart, sortStart);
assert.ok(preparation.includes("const log = p.logs[originalIndex];"), "Original log indices must be preserved for legacy log actions.");
assert.ok(preparation.includes("if (addedAtSortDate !== null && sortDate !== null && sortDate < addedAtSortDate) continue;"), "Pre-plant journal entries must still be skipped.");
assert.ok(preparation.includes("timelineLogs.push({") && preparation.includes("formattedText: formatGrowthLogText(log.text, log.type)"), "Visible entries must retain their precomputed timeline fields and one-time text formatting.");
assert.ok(!preparation.includes(".forEach("), "Timeline preparation must not use callback iteration.");

console.log("Journal timeline preparation uses indexed direct iteration and preserves filtering, legacy indices, and one-time formatting.");
