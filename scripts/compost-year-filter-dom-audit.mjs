import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf('const compostYearSet = new Set();');
const end = app.indexOf("\n            } else {", start);
assert.ok(start >= 0 && end > start, 'Compost year filter renderer must exist.');
const source = app.slice(start, end);

assert.ok(!['.innerHTML =', '.outerHTML =', 'insertAdjacentHTML', 'document.write('].some(sink => source.includes(sink)),
  'Compost year filters must not parse HTML strings.');
for (const requirement of [
  "document.createDocumentFragment()",
  "const allYearsActive = selectedYear === '';",
  "allYearsButton.dataset.archiveYear = '';",
  "allYearsButton.textContent = 'All years';",
  "for (const year of compostYears) {",
  "button.dataset.archiveYear = year",
  "button.textContent = year",
  "button.setAttribute('aria-pressed', active ? 'true' : 'false')",
  "yearButtons.append(button);",
  "locationTabs.replaceChildren(yearButtons)"
]) {
  assert.ok(source.includes(requirement), 'Missing safe Compost year filter requirement: ' + requirement);
}
assert.ok(!source.includes('compostYears.map(') && !source.includes('yearOptions.map('),
  'Compost year filters must not create intermediate mapped arrays.');
assert.ok(app.includes("filterButton.dataset.archiveYear"));
assert.ok(app.includes("setPlantArchiveYear(filterButton.dataset.archiveYear)"));
console.log('Compost year-filter DOM rendering audit passed.');
