import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderIconPickerGrid(");
const end = app.indexOf("function selectCropIcon(", start);
assert.ok(start >= 0 && end > start, "Crop icon selection controls must exist.");
const renderer = app.slice(start, end);
assert.ok(renderer.includes("button.setAttribute('aria-label', item.label);"), "Every crop icon must expose its visible label to assistive technology.");
assert.ok(renderer.includes("button.setAttribute('aria-pressed', String(isSelected));"), "Crop icon selection state must be announced as a pressed toggle.");
assert.ok(renderer.includes("button.title = item.label;"), "The existing pointer tooltip must be retained.");
assert.ok(renderer.includes("button.dataset.cropIconKey = item.key;"), "Crop icon selection must retain its delegated data key.");
console.log("Crop icon controls expose an accessible name and their selected state.");
