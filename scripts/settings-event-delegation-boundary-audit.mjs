import fs from 'node:fs';
import assert from 'node:assert/strict';

const source = fs.readFileSync('scripts/settings-events.js', 'utf8');

assert.ok(source.includes('const clickActions = {'), 'Settings click actions must use an explicit allowlist.');
for (const action of [
  'verify-mfa-enrollment',
  'change-sign-in-email',
  'save-profile-preferences',
  'add-location',
  'add-library-plant',
  'refresh-admin-users',
  'close-profile-saved',
  'close-scanner-saved',
  'close-growing-picker'
]) {
  assert.ok(source.includes("'" + action + "'"), 'Missing approved settings action: ' + action);
}
assert.ok(source.includes("event.target instanceof Element ? event.target.closest('[data-gr-settings-action]') : null"),
  'Click delegation must resolve only Element targets and approved action attributes.');
assert.ok(source.includes('clickActions[target.dataset.grSettingsAction]?.(target)'),
  'Only allowlisted settings actions may be invoked.');
assert.ok(source.includes("target.dataset.grSettingsAction === 'close-growing-picker'") &&
  source.includes('event.preventDefault();') && source.includes('event.stopPropagation();'),
  'Growing-picker close action must suppress unintended default and bubbling behavior.');
assert.ok(source.includes("target.matches('[data-gr-settings-change=\"mfa-toggle\"]')") &&
  source.includes('window.handleGROnoteMfaToggle?.(target.checked)'),
  'MFA preference changes must pass the checkbox boolean, not untrusted markup.');
assert.ok(source.includes("target.matches('[data-gr-settings-change=\"location-header-weather\"]')") &&
  source.includes('window.setLocationHeaderWeatherVisibility?.(target.checked)'),
  'Weather preference changes must pass the checkbox boolean.');
assert.ok(source.includes("target.matches('[data-gr-settings-submit=\"admin-invite\"]')") &&
  source.includes('event.preventDefault();') && source.includes('window.inviteFloraAdminUser?.(event)'),
  'Admin invite submission must be explicitly scoped and prevent native navigation.');
assert.ok(source.includes("target.matches('[data-gr-settings-keydown=\"add-location\"]')") &&
  source.includes("if (event.key !== 'Enter') return;") &&
  source.includes('event.preventDefault();'),
  'Add-location keyboard handling must be scoped to the Enter key.');
assert.ok(source.includes("control.closest('details#plant-medium-dropdown, details#plant-setup-dropdown')") &&
  source.includes('if (details) details.open = false;'),
  'Growing-picker close action must resolve only the known picker details elements.');
assert.doesNotMatch(source, /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write|eval\s*\(/,
  'Settings event delegation must not introduce HTML parsing or dynamic evaluation.');
assert.ok(source.includes("'use strict';"), 'Settings event module must remain strict-mode.');

console.log('Settings event delegation boundary audit passed.');
