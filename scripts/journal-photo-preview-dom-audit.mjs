import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf('function renderJournalPhotoPreviews()');
const end = app.indexOf('function removeJournalPhoto(index)', start);
assert.ok(start >= 0 && end > start, 'Journal photo preview renderer must exist.');
const source = app.slice(start, end);

assert.ok(!/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(source),
  'Journal photo previews must not parse HTML strings.');
for (const requirement of [
  "const previewItems = document.createDocumentFragment();",
  "for (let index = 0; index < journalSelectedFiles.length; index++) {",
  "const file = journalSelectedFiles[index];",
  "previewItems.append(item);",
  "const url = URL.createObjectURL(file)",
  "image.src = url",
  "image.alt = 'Selected journal photo ' + (index + 1)",
  "removeButton.setAttribute('data-journal-photo-remove', String(index))",
  "removeIcon.className = 'fa-solid fa-xmark'",
  "preview.replaceChildren(previewItems)",
  "preview.addEventListener('click'"
]) {
  assert.ok(source.includes(requirement), 'Missing safe journal photo preview requirement: ' + requirement);
}
assert.ok(!source.includes('journalSelectedFiles.map('),
  'Journal photo previews must not create an intermediate mapped DOM array.');
assert.ok(source.includes('URL.revokeObjectURL(url)'));
assert.ok(source.includes('Number.isSafeInteger(index)'));
console.log('Journal photo preview DOM rendering audit passed.');
