import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync("app.css", "utf8");
const start = css.lastIndexOf("Give keyboard users a consistent, high-contrast focus indicator.");
assert.ok(start >= 0, "A shared keyboard focus indicator must be documented.");
const focusRules = css.slice(start);
assert.ok(focusRules.includes(":where(button, a, input, select, textarea, [tabindex]:not([tabindex=\"-1\"])):focus-visible"), "Keyboard focus styling must cover native controls, links and custom tab stops.");
assert.ok(focusRules.includes("outline: 3px solid #31583b !important"), "Keyboard focus must have a visible 3px GROnote-green outline.");
assert.ok(focusRules.includes("outline-offset: 3px !important"), "Keyboard focus outline must be offset from the control.");
console.log("Keyboard focus indicators cover buttons, links, form controls and custom tab stops.");
