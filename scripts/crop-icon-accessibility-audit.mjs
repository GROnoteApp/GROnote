import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const marker = 'data-crop-icon-key="${escapeHtml(item.key)}"';
const start = app.indexOf(marker);
assert.ok(start >= 0, "Crop icon selection controls must exist.");
const buttonStart = app.lastIndexOf("<button", start);
const buttonEnd = app.indexOf("</button>", start);
assert.ok(buttonStart >= 0 && buttonEnd > start, "Crop icon selection must be rendered as a button.");
const button = app.slice(buttonStart, buttonEnd);
assert.ok(button.includes('aria-label="${escapeHtml(item.label)}"'), "Every crop icon must expose its visible label to assistive technology.");
assert.ok(button.includes('aria-pressed="${isSelected ? \'true\' : \'false\'}"'), "Crop icon selection state must be announced as a pressed toggle.");
assert.ok(button.includes('title="${escapeHtml(item.label)}"'), "The existing pointer tooltip must be retained.");
console.log("Crop icon controls expose an accessible name and their selected state.");
