import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf('async function refreshFloraAdminUsers(context = null) {');
const end = app.indexOf('async function inviteFloraAdminUser(event) {', start);
assert.ok(start >= 0 && end > start, 'Administrator user-list renderer must exist.');
const renderer = app.slice(start, end);

assert.ok(!/\\.innerHTML\\s*=|\\.outerHTML\\s*=|insertAdjacentHTML|document\\.write/.test(renderer),
  'Administrator user-list rendering must not parse HTML strings.');
for (const requirement of [
  'document.createElement(\'p\')',
  'document.createElement(\'div\')',
  'document.createElement(\'button\')',
  'email.textContent = user.email || \'(no email)\'',
  'username.textContent = user.username || \'Not set\'',
  'statusButton.dataset.userId = String(user.id || \'\')',
  'deleteButton.dataset.userEmail = String(user.email || \'\')',
  'list.replaceChildren(...rows)',
  'list.replaceChildren()',
  'statusButton.dataset.floraAdminAction = \'status\'',
  'deleteButton.dataset.floraAdminAction = \'delete\''
]) {
  assert.ok(renderer.includes(requirement), 'Missing safe administrator DOM requirement: ' + requirement);
}

console.log('Administrator user-list DOM rendering audit passed.');
