import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf('const compostYears = [...new Set([');
const end = app.indexOf("\n            } else {", start);
assert.ok(start >= 0 && end > start, 'Compost year filter renderer must exist.');
const source = app.slice(start, end);

assert.ok(!['.innerHTML =', '.outerHTML =', 'insertAdjacentHTML', 'document.write('].some(sink => source.includes(sink)),
  'Compost year filters must not parse HTML strings.');
for (const requirement of [
  "const yearOptions = [{ value: '', label: 'All years' }",
  "document.createElement('button')",
  "button.dataset.archiveYear = item.value",
  "button.textContent = item.label",
  "button.setAttribute('aria-pressed', active ? 'true' : 'false')",
  "locationTabs.replaceChildren(...yearButtons)"
]) {
  assert.ok(source.includes(requirement), 'Missing safe Compost year filter requirement: ' + requirement);
}
assert.ok(app.includes("filterButton.dataset.archiveYear"));
assert.ok(app.includes("setPlantArchiveYear(filterButton.dataset.archiveYear)"));
console.log('Compost year-filter DOM rendering audit passed.');
