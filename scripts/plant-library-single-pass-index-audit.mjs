import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const start = app.indexOf('function renderMyPlantLibrary()');
const end = app.indexOf('function getDesktopStartupTab()', start);
assert.ok(start >= 0 && end > start, 'Plant library renderer must exist.');
const renderer = app.slice(start, end);
const rowPass = renderer.indexOf('for (let index = 0; index < rows.length; index++) {');
assert.ok(rowPass >= 0, 'Plant library rows must be indexed with direct iteration.');
const rowPassEnd = renderer.indexOf('\n            }', rowPass);
assert.ok(rowPassEnd > rowPass, 'Plant library row indexing pass must close cleanly.');
const indexing = renderer.slice(rowPass, rowPassEnd);
for (const expected of ['const row = rows[index];','const key = row.name.toLocaleLowerCase();','plantNames.add(key);','const letter = row.name.trim().charAt(0).toLocaleUpperCase();','if (/^[A-Z]$/.test(letter)) letters.add(letter);',"if (selectedLetter !== 'ALL' && letter !== selectedLetter) continue;",'if (!grouped.has(key)) grouped.set(key, { name: row.name, entries: [] });','grouped.get(key).entries.push({ ...row, rowIndex: index });']) assert.ok(indexing.includes(expected), 'Single-pass indexing must preserve: ' + expected);
assert.ok(renderer.includes('count.textContent = plantNames.size +'), 'Plant counts must use the distinct-name set size.');
assert.ok(renderer.includes('const sortedLetters = [...letters].sort();') &&
  renderer.includes("alphabetButtons.append(createAlphabetButton('ALL'));") &&
  renderer.includes('for (const letter of sortedLetters) {') &&
  renderer.includes('alphabetButtons.append(createAlphabetButton(letter));'),
  'Alphabet buttons must retain sorted letters and the All option.');
assert.ok(renderer.includes('const visibleGroups = [...grouped.values()]') && renderer.includes('.sort((a, b) => a.name.localeCompare(b.name));'), 'Only already-filtered groups must be sorted for rendering.');
assert.ok(!renderer.includes('.filter(group => myPlantLibraryLetterFilter'), 'Letter filtering must not require a second group traversal.');
assert.ok(!renderer.includes('rows.map(row => row.name.toLocaleLowerCase())') && !renderer.includes('rows.map(row => row.name.trim().charAt(0).toLocaleUpperCase())'), 'Separate name and alphabet passes must not be recreated.');
assert.equal((renderer.match(/for \(let index = 0; index < rows\.length; index\+\+\)/g) || []).length, 1, 'The renderer must group, index and letter-filter rows in only one traversal.');
console.log('Plant library names, alphabet and groups are indexed in one pass.');
