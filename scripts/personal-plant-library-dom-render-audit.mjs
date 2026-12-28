import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf('function renderMyPlantLibrary()');
const end = app.indexOf('function getDesktopStartupTab()', start);
assert.ok(start >= 0 && end > start, 'Personal plant library renderer must exist.');
const source = app.slice(start, end);

assert.ok(!/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(source),
  'Personal plant library must not parse HTML strings.');
for (const requirement of [
  "heading.textContent = group.name",
  "selectButton.textContent = row.variety",
  "noVariety.textContent = 'No variety'",
  "empty.textContent = 'No plants under ' + myPlantLibraryLetterFilter + '.'",
  "list.replaceChildren(groupElements)",
  "const groupElements = document.createDocumentFragment()",
  "for (const group of visibleGroups) {",
  "const entryElements = document.createDocumentFragment()",
  "for (const row of group.entries) {",
  "entryElements.append(rowElement)",
  "entries.replaceChildren(entryElements)",
  "groupElements.append(groupElement)",
  "selectButton.setAttribute('data-my-plant-library-action', 'select')",
  "editButton.setAttribute('data-my-plant-library-action', 'edit')",
  "deleteButton.setAttribute('data-my-plant-library-action', 'delete')"
]) {
  assert.ok(source.includes(requirement), 'Missing personal plant library DOM requirement: ' + requirement);
}
assert.ok(source.includes("selectButton.setAttribute('data-my-plant-library-index', String(row.rowIndex))"));
assert.ok(source.includes("editButton.setAttribute('data-my-plant-library-index', String(row.rowIndex))"));
assert.ok(source.includes("deleteButton.setAttribute('data-my-plant-library-index', String(row.rowIndex))"));
assert.ok(source.includes("const alphabetButtons = document.createDocumentFragment();"));
assert.ok(source.includes("for (const letter of sortedLetters) {"));
assert.ok(source.includes("alphabetButtons.append(createAlphabetButton(letter));"));
assert.ok(source.includes("alphabet.replaceChildren(alphabetButtons);"));
console.log('Personal plant library DOM rendering audit passed.');
