import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');

const cardStart = app.indexOf('const cardMarkup = (p, groupLocation');
const cardEnd = app.indexOf('// The Compost bin is grouped by each plant\'s sowing year', cardStart);
assert.ok(cardStart >= 0 && cardEnd > cardStart, 'Plant-card renderer boundaries must remain valid.');
const card = app.slice(cardStart, cardEnd);

for (const [label, requirement] of [
  ['plant identifier', 'data-gronote-journal-plant-id="\${escapeHtml(String(p.id))}"'],
  ['accessible plant name', 'aria-label="Open growth journal for \${escapeHtml(p.name)}"'],
  ['plant name', '\${escapeHtml(p.name)}'],
  ['variety', "\${escapeHtml(p.variety || 'Standard Variety')}"],
  ['notes', "\${escapeHtml(p.notes || 'No notes added.')}"],
  ['growing medium', "\${escapeHtml(p.medium || 'Not specified')}"],
  ['setup details', '\${escapeHtml(setupLabel)}'],
  ['sowing date', "\${escapeHtml(p.date || 'Not set')}"],
  ['plant photo URL', 'safePlantPhotoUrl(p.customIconUrl)'],
  ['photo URL attribute', 'escapeHtml(plantPhotoUrl)'],
  ['cached feed reminder markup', "feedReminderByPlantId.get(String(p.id)) || ''"]
]) {
  assert.ok(card.includes(requirement), 'Plant-card rendering must safely handle ' + label + '.');
}
assert.ok(!/\sonclick\s*=/i.test(card), 'Plant cards must not introduce inline event handlers.');
assert.ok(card.includes('Number(p.quantity || 1)'), 'Plant quantity must remain numeric before rendering.');
assert.ok(card.includes('Number(p.remainingSeeds)'), 'Remaining seed counts must remain numeric before rendering.');
assert.ok(card.includes('Number(p.multisowPots || 0)'), 'Multisow counts must remain numeric before rendering.');

const locationStart = app.indexOf('container.innerHTML = orderedLocations.map((location, locationIndex) => {');
const locationEnd = app.indexOf("if (orderedLocations.some(location => locationTypes[location] === 'outdoor')) loadOutdoorWeather();", locationStart);
assert.ok(locationStart >= 0 && locationEnd > locationStart, 'Growing Location renderer boundaries must remain valid.');
const locations = app.slice(locationStart, locationEnd);

for (const [label, requirement] of [
  ['location heading', '\${escapeHtml(location)}'],
  ['weather data attribute', "data-location=\"' + escapeHtml(location)"],
  ['details toggle data attribute', 'data-location="\${escapeHtml(location)}"'],
  ['details toggle accessible label', 'location details for \${escapeHtml(location)}'],
  ['view toggle accessible label', 'aria-label="\${escapeHtml(location)} plant view"'],
  ['equipment summary label', 'escapeHtml(item)'],
  ['equipment edit data attribute', "data-location=\"' + escapeHtml(location)"],
  ['saved location description', 'escapeHtml(String(locationDetailText)'],
  ['plant cards', 'cards.map(plant => cardMarkup(plant, location, !activeGrid))']
]) {
  assert.ok(locations.includes(requirement), 'Growing Location rendering must safely handle ' + label + '.');
}
assert.ok(!/\sonclick\s*=/i.test(locations), 'Growing Location controls must not use inline event handlers.');

assert.ok(locations.includes('const locationDetailText = locationDetails[location];'), 'Saved location descriptions must be resolved once per group.');

const delegationStart = app.indexOf('// Delegate Growing Locations controls and accept only currently configured locations.');
const delegationEnd = app.indexOf('// Current outdoor conditions from Open-Meteo', delegationStart);
assert.ok(delegationStart >= 0 && delegationEnd > delegationStart, 'Growing Location delegated controls must exist.');
const delegation = app.slice(delegationStart, delegationEnd);
assert.ok(delegation.includes('plantLocations.includes(location)'), 'Location actions must reject locations not in the configured allowlist.');
assert.ok(delegation.includes("view === 'grid' || view === 'list'"), 'Location view actions must accept only supported view values.');
assert.ok(delegation.includes("control.hasAttribute('data-location-details-edit')"), 'Location edit action must remain delegated.');
assert.ok(delegation.includes("control.hasAttribute('data-location-details-toggle')"), 'Location visibility action must remain delegated.');


const cardMarkupStart = app.indexOf('const cardMarkup = (p, groupLocation');
const cardMarkupEnd = app.indexOf('// The Compost bin is grouped by each plant\'s sowing year', cardMarkupStart);
assert.ok(cardMarkupStart >= 0 && cardMarkupEnd > cardMarkupStart, 'Plant-card renderer boundaries must remain valid for location preference caching.');
const cardMarkup = app.slice(cardMarkupStart, cardMarkupEnd);
assert.ok(!cardMarkup.includes("getFloraAccountItem('flora_plant_location_details')"), 'Plant cards must not reread account location details individually.');
assert.ok(!cardMarkup.includes('JSON.parse('), 'Plant cards must not repeatedly parse saved location details.');
assert.ok(app.includes("savedLocationDetails = JSON.parse(getFloraAccountItem('flora_plant_location_details') || '{}') || {};"), 'Location details must be parsed once before the card renderer.');

console.log('Plant-card and Growing Location rendering safety audit passed.');
