import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const css = readFileSync("app.css", "utf8");
const start = app.indexOf("const cardMarkup =");
const end = app.indexOf("// The Compost bin", start);
assert.ok(start >= 0 && end > start, "Plant card markup must remain discoverable.");
const card = app.slice(start, end);
assert.match(card, /class="[^"]*plant-photo-no-frame/);
assert.match(card, /object-fit:cover/);
assert.match(card, /data-plant-photo-fallback="true"/);
assert.match(css, /#plants-grid \.plant-card \.plant-photo-no-frame\s*\{[\s\S]*?aspect-ratio:\s*1\s*\/\s*1\s*!important;[\s\S]*?overflow:\s*hidden\s*!important;/);
assert.match(css, /#plants-grid \.plant-card \.plant-photo-no-frame > img\s*\{[\s\S]*?width:\s*100%\s*!important;[\s\S]*?height:\s*100%\s*!important;[\s\S]*?object-fit:\s*cover\s*!important;[\s\S]*?object-position:\s*center\s*!important;/);
assert.match(css, /\.location-group-plants\.is-list-view \.plant-card \.plant-photo-no-frame/);
console.log("Plant photo thumbnail consistency audit passed.");
