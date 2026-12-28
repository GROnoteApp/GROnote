import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf("if (settingsList && settingsList.dataset.locationSettingsActionsBound !== 'true')");
const end = app.indexOf('async function fetchPlantLocationsFromCloudOrLocal()', start);
assert.ok(start >= 0 && end > start, 'Growing-location settings renderer must exist.');
const source = app.slice(start, end);

assert.ok(!/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(source),
  'Growing-location settings must not parse HTML strings.');
for (const requirement of [
  "nameInput.value = location",
  "nameInput.dataset.locationIndex = String(locationIndex)",
  "nameInput.dataset.locationSettingsAction = 'rename'",
  "typeSelect.dataset.locationSettingsAction = 'type'",
  "indoorOption.textContent = 'Indoor'",
  "outdoorOption.textContent = 'Outdoor'",
  "removeButton.dataset.locationSettingsAction = 'remove'",
  "postcodeInput.value = locationPostcodes[location] || ''",
  "postcodeInput.dataset.locationSettingsAction = 'postcode'",
  "lockButton.dataset.locationSettingsAction = 'postcode-lock'",
  "postcodeStatus.textContent = locationCoordinates[location]",
  "settingsList.replaceChildren(locationRows)",
  "const locationRows = document.createDocumentFragment()",
  "for (let locationIndex = 0; locationIndex < plantLocations.length; locationIndex++) {",
  "locationRows.append(row)"
]) {
  assert.ok(source.includes(requirement), 'Missing safe growing-location DOM requirement: ' + requirement);
}
for (const action of ['rename', 'type', 'remove', 'postcode', 'postcode-lock']) {
  assert.ok(source.includes("dataset.locationSettingsAction = '" + action + "'"),
    'Missing delegated location action: ' + action);
}
assert.ok(source.includes("settingsList.addEventListener('change'"));
assert.ok(source.includes("settingsList.addEventListener('keydown'"));
assert.ok(source.includes("settingsList.addEventListener('click'"));
assert.ok(source.includes('plantLocations.includes(location)'));
assert.ok(source.includes('Number.isInteger(locationIndex)'));
assert.ok(!source.includes('dataset.location = location'));

console.log('Growing-location settings DOM rendering audit passed.');
