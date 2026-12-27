import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync("app.css", "utf8");
const reducedMotionStart = css.lastIndexOf("@media (prefers-reduced-motion: reduce)");
assert.ok(reducedMotionStart >= 0, "A global reduced-motion media query must exist.");
const reducedMotion = css.slice(reducedMotionStart);
for (const selector of ["*", "*::before", "*::after"]) {
  assert.ok(reducedMotion.includes(selector), "Reduced-motion rules must cover " + selector + ".");
}
for (const declaration of [
  "animation-duration: 0.01ms !important",
  "animation-iteration-count: 1 !important",
  "transition-duration: 0.01ms !important",
  "scroll-behavior: auto !important"
]) {
  assert.ok(reducedMotion.includes(declaration), "Reduced-motion support must include " + declaration + ".");
}
console.log("Global reduced-motion support covers animations, transitions and smooth scrolling.");
