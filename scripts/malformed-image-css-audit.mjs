import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync("app.css", "utf8");
const lines = css.split(/\r?\n/);
const malformed = lines.filter(line => /^\s*!important;\s*$/.test(line));
assert.equal(malformed.length, 0,
  "CSS must not contain standalone !important declarations without a property.");

for (const selector of [
  "#plants-grid .plant-card .crop-badge-container img",
  "#journal-icon-container > div > img"
]) {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, "Expected image styling rule for " + selector + ".");
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  assert.ok(open > start && close > open, "Expected a complete CSS rule for " + selector + ".");
  const declarations = css.slice(open + 1, close);
  assert.match(declarations, /display:\s*block\s*!important;/,
    selector + " must retain its display declaration.");
  assert.match(declarations, /object-fit:\s*contain\s*!important;/,
    selector + " must retain its contain-fit image behavior.");
}

console.log("Image CSS rules contain valid declarations and no orphaned !important lines.");
