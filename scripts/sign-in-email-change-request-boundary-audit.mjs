import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf('async function requestSignInEmailChange()');
const end = app.indexOf('async function saveBrandingSettings()', start);
assert.ok(start >= 0 && end > start, 'Sign-in email change request implementation must exist.');
const source = app.slice(start, end);

for (const requirement of [
  'const requestedClient = supabaseClient;',
  'const requestedUserId = currentUser?.id;',
  'const requestedUser = currentUser;',
  "if (!requestedClient || !requestedUserId)",
  "document.getElementById('setting-login-email')",
  "String(emailInput?.value || '').trim().toLowerCase()",
  "String(requestedUser.email || '').trim().toLowerCase()",
  "if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(requestedEmail))",
  'if (requestedEmail === currentEmail)',
  'if (!window.confirm(',
  "new URL('https://gronote.pages.dev/')",
  "emailChangeRedirect.searchParams.set('email-change-confirmed', '1')",
  'if (currentUser?.id !== requestedUserId || supabaseClient !== requestedClient) return;',
  'requestedClient.auth.updateUser(',
  '{ email: requestedEmail }',
  '{ emailRedirectTo: redirectTo }',
  'if (data?.user) currentUser = data.user;',
  "console.error('Could not request GROnote sign-in email change:');",
  "button.textContent = originalText;",
  "button.style.opacity = ''; "
]) {
  assert.ok(source.includes(requirement), 'Missing sign-in email change boundary requirement: ' + requirement);
}

const confirmIndex = source.indexOf('if (!window.confirm(');
const updateIndex = source.indexOf('requestedClient.auth.updateUser(');
assert.ok(confirmIndex >= 0 && updateIndex > confirmIndex,
  'The user must confirm the email change before the Auth update is requested.');
assert.ok(source.indexOf('if (requestedEmail === currentEmail)') < updateIndex,
  'A request for the existing email address must be rejected before Auth is called.');
assert.ok(source.indexOf("if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(requestedEmail))") < updateIndex,
  'The requested email must pass format validation before Auth is called.');
assert.ok(source.indexOf('if (currentUser?.id !== requestedUserId || supabaseClient !== requestedClient) return;') < updateIndex &&
  source.lastIndexOf('if (currentUser?.id !== requestedUserId || supabaseClient !== requestedClient) return;') > updateIndex,
  'The active account and Supabase client must be checked before and after the asynchronous Auth request.');
assert.ok(!/\\.innerHTML\\s*=|\\.outerHTML\\s*=|insertAdjacentHTML|document\\.write/.test(source),
  'Sign-in email change must not parse account-provided data as HTML.');
assert.ok(!/console\\.(?:log|warn|error)\\([^\\n]*(?:requestedEmail|currentEmail|error\\.message)/.test(source),
  'Sign-in email addresses and raw Auth error messages must not be written to logs.');

console.log('Sign-in email change request boundary audit passed.');
