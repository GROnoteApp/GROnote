import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderMyPlantLibrary() {");
const end = app.indexOf("function getDesktopStartupTab()", start);
assert.ok(start >= 0 && end > start, "Personal plant library renderer must exist.");
const renderer = app.slice(start, end);

assert.ok(renderer.includes("const selectedLetter = myPlantLibraryLetterFilter;"),
  "The selected letter must be captured once before traversing library rows.");
assert.ok(renderer.includes("for (let index = 0; index < rows.length; index++) {") &&
  renderer.includes("const row = rows[index];"),
  "Plant library rows must be processed with indexed direct iteration.");
assert.ok(renderer.includes("plantNames.add(key);") &&
  renderer.includes("if (/^[A-Z]$/.test(letter)) letters.add(letter);"),
  "Distinct plant counts and the full alphabet must still include every library row.");
assert.ok(renderer.includes("if (selectedLetter !== 'ALL' && letter !== selectedLetter) continue;"),
  "Nonmatching rows must be skipped before group creation while preserving original row indices.");
assert.ok(renderer.includes("grouped.get(key).entries.push({ ...row, rowIndex: index });"),
  "Visible entries must retain their original library row index for delegated actions.");
assert.ok(!renderer.includes(".filter(group => myPlantLibraryLetterFilter"),
  "The grouped values must not be traversed again to apply the same letter filter.");
assert.ok(renderer.includes("const visibleGroups = [...grouped.values()]") &&
  renderer.includes(".sort((a, b) => a.name.localeCompare(b.name));"),
  "Only matching groups should be sorted for display.");
console.log("Plant library letter filtering is applied during its single indexed grouping pass.");
