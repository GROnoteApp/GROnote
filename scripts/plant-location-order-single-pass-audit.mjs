import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('function renderPlants()');
const groupStart = app.indexOf('const configuredLocationSet = new Set(plantLocations);', start);
const groupEnd = app.indexOf('// Read the account-scoped equipment settings once', groupStart);
assert.ok(start >= 0 && groupStart > start && groupEnd > groupStart, 'Active plant location ordering must exist.');
const ordering = app.slice(groupStart, groupEnd);
assert.ok(ordering.includes('const orderedLocations = [];'), 'Location order must be accumulated directly.');
assert.ok(ordering.includes('for (const location of plantLocations) {') && ordering.includes('if (!groups.has(location)) continue;') && ordering.includes('orderedLocations.push(location);'), 'Configured locations must retain their saved order.');
assert.ok(ordering.includes('for (const location of groups.keys()) {') && ordering.includes('if (configuredLocationSet.has(location)) continue;') && ordering.includes('orderedLocations.push(location);'), 'Unconfigured groups must be appended in their original Map insertion order.');
assert.ok(ordering.includes('let hasOutdoorLocation = false;') && (ordering.match(/if \(locationTypes\[location\] === \'outdoor\'\) hasOutdoorLocation = true;/g) || []).length === 2, 'Outdoor-location presence must be tracked while ordering groups, without a second scan.');
assert.ok(!ordering.includes('orderedLocations.some('), 'Outdoor groups must not require a second callback-based scan.');
assert.ok(!ordering.includes('.filter(') && !ordering.includes('...groups.keys()'), 'Ordering must not allocate intermediate filter or spread arrays.');
assert.ok(ordering.includes('const configuredLocationSet = new Set(plantLocations);'), 'Configured-location membership must remain constant-time.');
console.log('Plant location ordering preserves configured and extra-group order without temporary arrays.');
