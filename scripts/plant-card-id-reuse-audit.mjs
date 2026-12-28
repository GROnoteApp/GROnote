import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("const cardMarkup = (p, groupLocation, listViewOverride = null) => {");
const end = app.indexOf("\n            // The Compost bin is grouped", start);
assert.ok(start >= 0 && end > start, "Plant card renderer boundaries must be present.");

const card = app.slice(start, end);
assert.ok(card.includes("const plantId = String(p.id);"), "The plant identifier must be normalized once per card.");
assert.ok(card.includes("feedReminderByPlantId.get(plantId)"), "Feed reminder lookup must reuse the prepared plant identifier.");
assert.ok(card.includes('data-gronote-journal-plant-id="${escapeHtml(plantId)}"'), "Journal card markup must reuse the prepared plant identifier.");
assert.ok(card.includes("escapeHtml(plantId) + '\" data-plant-photo-fallback"), "Photo markup must reuse the prepared plant identifier.");
assert.equal((card.match(/String\(p\.id\)/g) || []).length, 1, "The plant identifier must not be converted repeatedly inside card rendering.");

console.log("Plant card identifier reuse audit passed.");
