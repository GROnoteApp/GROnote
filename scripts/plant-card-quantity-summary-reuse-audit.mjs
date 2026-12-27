import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const renderStart = app.indexOf("function renderPlants()");
const cardStart = app.indexOf("const cardMarkup =", renderStart);
const cardEnd = app.indexOf("// The Compost bin is grouped", cardStart);
assert.ok(renderStart >= 0 && cardStart > renderStart && cardEnd > cardStart,
  "Plant collection and card renderers must exist.");
const card = app.slice(cardStart, cardEnd);
const templateStart = card.indexOf("return `");
assert.ok(templateStart >= 0, "The card HTML template must be present.");
const template = card.slice(templateStart);

assert.ok(card.includes("const quantityCount = Number(p.quantity || 1);"),
  "The plant quantity must be converted once per card.");
assert.ok(card.includes("const quantityLabel = p.quantityType === 'seeds'"),
  "Seed, cutting and plant labels must retain their distinct wording.");
assert.ok(card.includes("const remainingSeedCount = Number(p.remainingSeeds);"),
  "Remaining seed quantity must be converted once per card.");
assert.ok(card.includes("const remainingCuttingCount = Number(p.remainingCuttings || (p.quantityType === 'cuttings' ? p.quantity : 0));"),
  "Remaining cutting quantity must preserve its existing fallback.");
assert.ok(card.includes("const quantitySummary = quantityLabel +"),
  "The complete quantity summary must be assembled before the HTML template.");
assert.ok(card.includes("${quantitySummary}</p>"),
  "The card must render the prepared quantity summary.");
assert.ok(!template.includes("Number(p.quantity || 1)"),
  "The card template must not repeatedly coerce the plant quantity.");
assert.ok(!template.includes("Number(p.remainingSeeds)"),
  "The card template must not repeatedly coerce the remaining seed quantity.");
assert.ok(!template.includes("Number(p.remainingCuttings"),
  "The card template must not repeatedly coerce the remaining cutting quantity.");
console.log("Plant-card quantity values and summary wording are prepared once per card.");
