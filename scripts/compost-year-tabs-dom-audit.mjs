import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf('const compostYears =');
const render = app.indexOf('locationTabs.replaceChildren(...yearItems.map(item => {', start);
assert.ok(start >= 0 && render > start, 'Compost year tab renderer must exist.');
const end = app.indexOf('} else {', render);
assert.ok(end > render, 'Compost year tab renderer boundary must exist.');
const source = app.slice(start, end);

assert.ok(!/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(source),
  'Compost year tabs must not parse HTML strings.');
for (const requirement of [
  "const yearItems = [{value:'',label:'All years'}",
  "locationTabs.replaceChildren(...yearItems.map(item => {",
  "button.dataset.archiveYear = item.value",
  "button.textContent = item.label",
  "button.setAttribute('aria-pressed', String(active))",
  "button.className = tabClass + (active ? ' is-active' : '')"
]) assert.ok(source.includes(requirement), 'Missing compost year tab DOM requirement: ' + requirement);
assert.ok(source.includes("filterButton.dataset.archiveYear"));
assert.ok(source.includes("setPlantArchiveYear(filterButton.dataset.archiveYear)"));
console.log('Compost year filter DOM rendering audit passed.');
