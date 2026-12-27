import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync("app.css", "utf8");
const requiredPageSelectors = [
  "html",
  "body",
  "body > main",
  "body > main > #view-plants",
  "body > main > #view-scanner",
  "body > main > #view-settings",
  "#view-plants",
  "#view-scanner",
  "#view-settings"
];

const pageCanvasStart = css.lastIndexOf("/* All app page canvases are white across desktop and mobile.");
assert.notEqual(pageCanvasStart, -1,
  "The shared white page-canvas rule must remain present near the end of app.css.");

const pageCanvasEnd = css.indexOf("}", pageCanvasStart);
assert.notEqual(pageCanvasEnd, -1, "The shared page-canvas rule must be complete.");
const pageCanvasRule = css.slice(pageCanvasStart, pageCanvasEnd + 1);

for (const selector of requiredPageSelectors) {
  assert.ok(pageCanvasRule.includes(selector),
    "The shared white page-canvas rule must cover " + selector + ".");
}

assert.match(pageCanvasRule, /background-color:\s*#ffffff\s*!important;/i,
  "All primary app page canvases must use a white background.");
assert.match(pageCanvasRule, /background-image:\s*none\s*!important;/i,
  "Primary app page canvases must not retain decorative background images.");

const authStart = css.lastIndexOf("/* Page-level wrappers used by the account and authentication screens. */");
assert.notEqual(authStart, -1,
  "Account and authentication page wrappers must retain their white canvas rule.");
const authEnd = css.indexOf("}", authStart);
const authRule = css.slice(authStart, authEnd + 1);
for (const selector of ["#login-screen", "#auth-screen", "#account-screen", ".auth-page", ".login-page"]) {
  assert.ok(authRule.includes(selector),
    "The white authentication canvas rule must cover " + selector + ".");
}
assert.match(authRule, /background-color:\s*#ffffff\s*!important;/i,
  "Authentication page wrappers must use a white background.");

console.log("White page canvases are enforced for all primary app views and authentication screens.");
