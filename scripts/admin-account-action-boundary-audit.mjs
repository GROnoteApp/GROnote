import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf('function captureFloraAdminContext() {');
const end = app.indexOf('const floraInitialParams = new URLSearchParams(window.location.search);', start);
assert.ok(start >= 0 && end > start, 'Administrator account action boundary must exist.');
const source = app.slice(start, end);

assert.ok(source.includes("currentUser?.app_metadata?.role !== 'admin'"),
  'Administrator context must require an authenticated administrator role.');
assert.ok(source.includes('const requestedClient = supabaseClient;') &&
  source.includes('const requestedUserId = currentUser?.id;'),
  'Administrator context must bind the current client and user identity.');
assert.ok(source.includes('currentUser?.id === requestedUserId') &&
  source.includes('supabaseClient === requestedClient') &&
  source.includes("currentUser?.app_metadata?.role === 'admin'"),
  'Every asynchronous administrator operation must be able to detect a changed session, client, or role.');

const callStart = source.indexOf('async function callFloraAdmin(');
const callEnd = source.indexOf('function escapeFloraAdminText', callStart);
assert.ok(callStart >= 0 && callEnd > callStart, 'Administrator API wrapper must exist.');
const call = source.slice(callStart, callEnd);
assert.ok((call.match(/assertFloraAdminContext\(context\)/g) || []).length >= 3,
  'Administrator API wrapper must revalidate context before and after the request and before surfacing errors.');
assert.ok(call.includes("functions.invoke('admin-users'") &&
  call.includes("typeof error.context.json === 'function'") &&
  call.includes('await error.context.json()'),
  'Administrator API calls must use the intended function and safely parse optional error responses.');

const refreshStart = source.indexOf('async function refreshFloraAdminUsers(');
const refreshEnd = source.indexOf('async function inviteFloraAdminUser', refreshStart);
assert.ok(refreshStart >= 0 && refreshEnd > refreshStart, 'Administrator list refresh must exist.');
const refresh = source.slice(refreshStart, refreshEnd);
assert.ok(refresh.includes('Array.isArray(result.users) ? result.users : []') &&
  refresh.includes('if (!list || !adminContext.isCurrent()) return;') &&
  refresh.includes('document.createDocumentFragment()') &&
  refresh.includes('for (const user of users) {') &&
  refresh.includes('accountRows.append(row)') &&
  refresh.includes('list.replaceChildren(accountRows)') &&
  !refresh.includes('users.map(') &&
  refresh.includes('list.replaceChildren()'),
  'Administrator list refresh must validate response shape and session before rendering.');
assert.ok(refresh.includes('email.textContent = user.email ||') &&
  refresh.includes('username.textContent = user.username ||') &&
  refresh.includes("statusButton.dataset.userId = String(user.id || '')") &&
  refresh.includes("deleteButton.dataset.userId = String(user.id || '')"),
  'Administrator-supplied account data must be rendered as text and identifiers stored as data attributes.');
assert.doesNotMatch(refresh, /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/,
  'Administrator list rendering must not parse HTML strings.');

const inviteStart = source.indexOf('async function inviteFloraAdminUser(event) {');
const inviteEnd = source.indexOf('async function deleteFloraAdminTestAccount', inviteStart);
assert.ok(inviteStart >= 0 && inviteEnd > inviteStart, 'Administrator invitation action must exist.');
const invite = source.slice(inviteStart, inviteEnd);
assert.ok(invite.includes('event.preventDefault()') &&
  invite.includes('captureFloraAdminContext()') &&
  invite.includes("new URL('https://gronote.pages.dev/')") &&
  invite.includes("searchParams.set('invite', '1')") &&
  invite.includes('assertFloraAdminContext(adminContext)') &&
  invite.includes('finally {') &&
  invite.includes('adminContext.isCurrent()'),
  'Invitation flow must prevent native submission, use a fixed redirect, and guard async completion and UI restoration.');

const deleteStart = source.indexOf('async function deleteFloraAdminUser(userId, email) {');
const statusStart = source.indexOf('async function setFloraAdminUserStatus(userId, action) {', deleteStart);
assert.ok(deleteStart >= 0 && statusStart > deleteStart, 'Administrator delete and status actions must exist.');
const deletion = source.slice(deleteStart, statusStart);
assert.ok(deletion.includes('if (!userId) return;') &&
  deletion.includes('if (!confirm(') &&
  deletion.includes('if (!adminContext.isCurrent()) return;') &&
  deletion.includes("callFloraAdmin('delete-user', { user_id: userId }, adminContext)") &&
  deletion.includes('assertFloraAdminContext(adminContext)'),
  'Account deletion must require an identifier, explicit confirmation, a current admin session, and the authenticated delete endpoint.');

const status = source.slice(statusStart);
assert.ok(status.includes("action === 'disable' ? 'disable' : 're-enable'") &&
  status.includes('if (!confirm(') &&
  status.includes("if (!adminContext.isCurrent()) return;") &&
  status.includes('callFloraAdmin(action, { user_id: userId }, adminContext)') &&
  status.includes('assertFloraAdminContext(adminContext)'),
  'Account status changes must confirm intent and revalidate the administrator context.');

const delegation = source.slice(source.indexOf("document.addEventListener('click', event => {"));
assert.ok(delegation.includes("event.target?.closest?.('#flora-admin-users [data-flora-admin-action]')") &&
  delegation.includes("statusAction !== 'disable' && statusAction !== 'enable'") &&
  delegation.includes("action === 'delete'"),
  'Delegated account actions must be scoped to the administrator list and validate action values.');

console.log('Administrator account action boundary audit passed.');
