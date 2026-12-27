import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderPlants()");
const end = app.indexOf("const cardMarkup =", start);
assert.ok(start >= 0 && end > start, "Plant collection renderer must exist.");
const renderer = app.slice(start, end);

assert.ok(renderer.includes("if (rawQuery.trim())"), "A non-empty search must be distinguished from a genuinely empty collection.");
assert.ok(renderer.includes("No matching plants found"), "Unmatched searches must have an accurate heading.");
assert.ok(renderer.includes("Try a different search, or clear your search"), "Unmatched searches must explain how to recover.");
assert.ok(renderer.includes("data-clear-plant-search"), "Unmatched searches must expose a clear-search action.");
assert.ok(renderer.includes("clearSearchButton.addEventListener('click'"), "Clear search must be an active control.");
assert.ok(renderer.includes("searchInput.value = '';"), "Clear search must remove the query.");
assert.ok(renderer.includes("searchInput.focus();"), "Clear search must return focus to the search field.");
assert.ok(renderer.includes("if (previousClearSearch) previousClearSearch.remove();"), "Repeated renders must not duplicate clear-search controls.");
assert.ok(renderer.includes("emptyAction.style.display = 'none'"), "The add-plant action must not be shown for a search miss.");
console.log("Plant search no-results state distinguishes empty gardens and provides a keyboard-accessible clear action.");
