import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderMultisowContainerRows(plant) {");
const end = app.indexOf("function toggleGerminationSection()", start);
assert.ok(start >= 0 && end > start, "Multi-sow container renderer must exist.");
const renderer = app.slice(start, end);

assert.ok(renderer.includes("const fragment = document.createDocumentFragment();"),
  "Rendered container rows must be collected in a document fragment.");
assert.ok(renderer.includes("for (const state of data.states) {"),
  "Container rows must be created with direct iteration.");
assert.ok(renderer.includes("fragment.append(row);") &&
  renderer.includes("host.replaceChildren(fragment);"),
  "Rows must be appended in source order and committed to the host in one operation.");
assert.ok(!renderer.includes("data.states.map(") && !renderer.includes("host.replaceChildren(...rows)"),
  "The renderer must not allocate an intermediate DOM-node array or spread it into replaceChildren.");
for (const requirement of [
  "heading.textContent = data.label + ' ' + state.index",
  "germinationInput.setAttribute('data-ms-germ', String(state.index))",
  "removedInput.setAttribute('data-ms-thin', String(state.index))",
  "germinationInput.max = String(seedLimit)",
  "removedInput.max = String(remaining)",
  "row.append(summary, germinationControl, removedControl)"
]) {
  assert.ok(renderer.includes(requirement), "Container row behaviour must remain: " + requirement);
}
console.log("Multi-sow rows are rendered into one document fragment without an intermediate array.");
