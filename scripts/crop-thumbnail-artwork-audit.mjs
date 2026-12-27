import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const css = readFileSync("app.css", "utf8");
const start = app.indexOf("function renderIconPickerGrid(");
const end = app.indexOf("function selectCropIcon(", start);
assert.ok(start >= 0 && end > start, "Crop icon picker renderer must exist.");
const renderer = app.slice(start, end);
assert.ok(renderer.includes('<div class="w-full h-full min-w-0 min-h-0">${svgMarkup}</div>'),
  "Crop illustrations must use the full available square picker area.");
assert.ok(renderer.includes('aria-pressed="${isSelected ? \'true\' : \'false\'}"'),
  "Selected crop state must remain accessible.");
const marker = "Crop illustrations use the full square thumbnail area without changing photo crops.";
const styleStart = css.lastIndexOf(marker);
assert.ok(styleStart >= 0, "Crop illustration sizing rules must be present.");
const styles = css.slice(styleStart);
assert.ok(styles.includes("#icon-picker-grid button > div"));
assert.ok(styles.includes("width: 100% !important"));
assert.ok(styles.includes("height: 100% !important"));
assert.ok(styles.includes("object-fit: contain !important"));
assert.ok(styles.includes("#icon-picker-grid button > div > img"));
assert.ok(styles.includes("#icon-picker-grid button > div > svg"));
console.log("Crop thumbnail artwork fills the picker tile while preserving the illustration and photo-crop paths.");
