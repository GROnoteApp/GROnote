import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf('function showPlantLocationAddedPopup(locationName)');
const end = app.indexOf('async function addPlantLocation()', start);
assert.ok(start >= 0 && end > start, 'Location-added confirmation must exist.');
const source = app.slice(start, end);

assert.ok(!/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(source),
  'Location-added confirmation must not parse HTML strings.');
for (const requirement of [
  "message.textContent = '“' + String(locationName || '')",
  "heading.textContent = 'Location added'",
  "doneButton.textContent = 'Done'",
  "dialog.setAttribute('role', 'dialog')",
  "dialog.setAttribute('aria-modal', 'true')",
  "doneButton.setAttribute('data-location-popup-close', '')",
  "overlay.addEventListener('click'",
  "event.key === 'Escape'",
  "overlay.querySelector('[data-location-popup-close]')?.focus()"
]) assert.ok(source.includes(requirement), 'Missing location confirmation DOM requirement: ' + requirement);
console.log('Location-added confirmation DOM rendering audit passed.');
