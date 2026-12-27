import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync("app.css", "utf8");
assert.ok(!css.includes('[class~=""]'), "CSS must not contain empty class-token selectors.");
assert.ok(css.includes('body[data-accent] [class~="hover:bg-emerald-700"]:hover'),
  "The accent theme must override the emerald-700 hover utility.");
assert.ok(css.includes('body[data-accent] [class~="hover:bg-emerald-800"]:hover'),
  "The accent theme must override the emerald-800 hover utility.");
assert.ok(css.includes("button.hover\\\\:bg-emerald-700:hover"),
  "The fixed green button hover treatment must remain available.");
console.log("Accent-theme hover selectors target real utility classes; no empty class selectors remain.");
