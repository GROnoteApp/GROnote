import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const htmlParsingSink = /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/;
for (const sink of ['node.innerHTML = value', 'node.outerHTML = value', 'node.insertAdjacentHTML(\'beforeend\', value)', 'document.write(value)']) {
  assert.equal(htmlParsingSink.test(sink), true, 'HTML parsing sink self-test failed: ' + sink);
}
assert.equal(htmlParsingSink.test('node.textContent = value'), false, 'Text-only DOM updates must remain allowed.');
const start = app.indexOf('async function saveBrandingSettings()');
const end = app.indexOf('function renderIconPickerGrid(', start);
assert.ok(start >= 0 && end > start, 'Profile username update implementation must exist.');
const source = app.slice(start, end);

for (const requirement of [
  'const requestedClient = supabaseClient;',
  'const requestedUserId = currentUser?.id;',
  'const requestedUser = currentUser;',
  'const isRequestCurrent = () => currentUser?.id === requestedUserId && supabaseClient === requestedClient;',
  "const requestedUsername = (usernameInput?.value || '').trim().replace(/^@/, '');",
  "if (!/^[A-Za-z0-9._-]{3,24}$/.test(requestedUsername))",
  'requestedClient.rpc(\'gronote_claim_username\', {',
  'p_username: requestedUsername',
  'requestedClient.auth.updateUser({',
  'data: { username: requestedUsername }',
  'requestedClient.auth.getUser()',
  'currentUser = userData.user || currentUser;',
  'appSettings.username = requestedUsername;',
  'setFloraAccountItem(\'flora_settings\', JSON.stringify(appSettings));',
  "markFloraSyncPending('profile');",
  'applyBranding();',
  'updateMobileWelcomeGreeting();'
]) {
  assert.ok(source.includes(requirement), 'Missing profile username boundary requirement: ' + requirement);
}

const reserveIndex = source.indexOf('requestedClient.rpc(\'gronote_claim_username\'');
const updateIndex = source.indexOf('requestedClient.auth.updateUser(');
const refreshIndex = source.indexOf('requestedClient.auth.getUser()');
const localPersistIndex = source.indexOf("setFloraAccountItem('flora_settings'");
assert.ok(reserveIndex >= 0 && updateIndex > reserveIndex,
  'The username reservation must succeed before Auth metadata is updated.');
assert.ok(refreshIndex > updateIndex,
  'The updated authenticated user must be refreshed after the Auth metadata update.');
assert.ok(localPersistIndex > refreshIndex,
  'Local profile persistence must occur only after the remote Auth update and user refresh.');

assert.ok(source.includes('if (usernameError) throw usernameError;'),
  'A failed username reservation must stop the profile update.');
assert.ok(source.includes('if (error) {') &&
  source.includes('requestedClient.rpc(\'gronote_claim_username\', {\n                                    p_username: previousUsername'),
  'A failed Auth metadata update must attempt to restore the previous username reservation.');
assert.ok(source.includes('if (isRequestCurrent()) {') &&
  source.includes('if (!isRequestCurrent()) return;'),
  'Async profile operations must be guarded against account or client changes.');
assert.ok(source.includes('if (rollbackError) console.error(\'Could not restore the previous username reservation:\');'),
  'Rollback failures must be logged without exposing the underlying error object.');
assert.ok(source.includes("console.error('Could not update GROnote profile:');"),
  'Profile failures must use a redacted diagnostic message.');
assert.ok(!htmlParsingSink.test(source),
  'Profile settings must not parse account data as HTML.');
assert.ok(source.indexOf('if (!isRequestCurrent()) return;') < localPersistIndex,
  'A stale account request must not persist the previous account’s profile locally.');

console.log('Profile username update boundary audit passed.');
