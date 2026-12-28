import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync("app.js", "utf8");
const paletteMatch = app.match(/const COLOR_NAME_PALETTE = (\[[\s\S]*?\n        \]);/);
assert.ok(paletteMatch, "The existing tag colour palette must remain available.");
const palette = vm.runInNewContext("(" + paletteMatch[1] + ")");
const cacheStart = app.indexOf("const COLOR_NAME_PALETTE_RGB =");
const helperStart = app.indexOf("function getCommonColorName(hex) {", cacheStart);
const helperEnd = app.indexOf("\n        }", helperStart);
assert.ok(cacheStart >= 0 && helperStart > cacheStart && helperEnd > helperStart,
  "Cached RGB palette and colour-name lookup must exist.");
const implementation = app.slice(cacheStart, helperEnd + "\n        }".length);
assert.ok(!implementation.includes("Math.sqrt") && !implementation.includes("Math.pow") &&
  !implementation.includes("colorDistance(") && !implementation.includes("COLOR_NAME_PALETTE.forEach"),
  "Colour lookup must avoid square roots, repeated power calls, and callback iteration.");

const optimized = vm.runInNewContext(
  paletteMatch[0] + "\n" + implementation + "\ngetCommonColorName",
  { COLOR_NAME_PALETTE: palette }
);
function legacy(hex) {
  if (!hex) return "Custom Tag Color";
  let closestName = "Custom Tag Color";
  let minDiff = Infinity;
  for (const color of palette) {
    const r1 = parseInt(hex.substring(1, 3), 16) || 0;
    const g1 = parseInt(hex.substring(3, 5), 16) || 0;
    const b1 = parseInt(hex.substring(5, 7), 16) || 0;
    const r2 = parseInt(color.hex.substring(1, 3), 16) || 0;
    const g2 = parseInt(color.hex.substring(3, 5), 16) || 0;
    const b2 = parseInt(color.hex.substring(5, 7), 16) || 0;
    const diff = Math.sqrt((r1-r2)**2 + (g1-g2)**2 + (b1-b2)**2);
    if (diff < minDiff) { minDiff = diff; closestName = color.name; }
  }
  return closestName;
}
const samples = [
  "", "#000000", "#ffffff", "#dc2626", "#123456", "#f7f6f0",
  "#294b34", "#c4557c", "#8094c5", "#ff0000", "#00ff00", "#0000ff",
  "#7f7f7f", "#abcdef", "#010203", "#ffff00"
];
for (const hex of samples) {
  assert.equal(optimized(hex), legacy(hex), "Colour name changed for " + hex);
}
console.log("Tag colour lookup caches palette RGB values and matches the previous nearest-colour result for all regression samples.");
