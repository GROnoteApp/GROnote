import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync("app.css", "utf8");
const marker = "Mobile accessibility: give labelled icon-only controls a comfortable 44px";
const start = css.lastIndexOf(marker);
assert.ok(start >= 0, "Mobile icon touch-target rules must be documented.");
const rules = css.slice(start);
assert.ok(rules.includes("@media (max-width: 640px)"), "Touch-target sizing must be limited to mobile widths.");
assert.ok(rules.includes(":where(button, a, summary)[aria-label]:has(> i:only-child)"), "Labelled icon-only controls must be covered.");
assert.ok(rules.includes("min-width: 44px !important"), "Icon controls must provide a minimum 44px width.");
assert.ok(rules.includes("min-height: 44px !important"), "Icon controls must provide a minimum 44px height.");
assert.ok(rules.includes(":has(> svg:only-child)") && rules.includes(":has(> img:only-child)"), "SVG and image icon controls must also be covered.");
console.log("Mobile labelled icon-only controls have minimum 44px touch targets; desktop and text controls remain unchanged.");
