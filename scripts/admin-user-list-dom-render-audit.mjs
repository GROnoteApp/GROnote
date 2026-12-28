import fs from 'node:fs';
import assert from 'node:assert/strict';

const app = fs.readFileSync('app.js', 'utf8');
const htmlParsingSink = /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/;
for (const sink of ['node.innerHTML = value', 'node.outerHTML = value', 'node.insertAdjacentHTML(\'beforeend\', value)', 'document.write(value)']) {
  assert.equal(htmlParsingSink.test(sink), true, 'HTML parsing sink self-test failed: ' + sink);
}
assert.equal(htmlParsingSink.test('node.textContent = value'), false, 'Text-only DOM updates must remain allowed.');
const start = app.indexOf('async function refreshFloraAdminUsers(context = null) {');
const end = app.indexOf('async function inviteFloraAdminUser(event) {', start);
assert.ok(start >= 0 && end > start, 'Administrator user-list renderer must exist.');
const renderer = app.slice(start, end);

assert.ok(!renderer.includes('users.map('),
  'Administrator user rows must be appended directly without an intermediate mapped array.');
assert.ok(!htmlParsingSink.test(renderer),
  'Administrator user-list rendering must not parse HTML strings.');
for (const requirement of [
  'document.createElement(\'p\')',
  'document.createElement(\'div\')',
  'document.createElement(\'button\')',
  'email.textContent = user.email || \'(no email)\'',
  'username.textContent = user.username || \'Not set\'',
  'statusButton.dataset.userId = String(user.id || \'\')',
  'deleteButton.dataset.userEmail = String(user.email || \'\')',
  'document.createDocumentFragment()',
  'for (const user of users) {',
  'accountRows.append(row)',
  'list.replaceChildren(accountRows)',
  'list.replaceChildren()',
  'statusButton.dataset.floraAdminAction = \'status\'',
  'deleteButton.dataset.floraAdminAction = \'delete\''
]) {
  assert.ok(renderer.includes(requirement), 'Missing safe administrator DOM requirement: ' + requirement);
}

console.log('Administrator user-list DOM rendering audit passed.');
