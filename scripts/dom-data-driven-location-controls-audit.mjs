import fs from 'node:fs';
import assert from 'node:assert/strict';

const source = fs.readFileSync('app.js', 'utf8');
const journalStart = source.indexOf('const journalLocationOptions = document.createDocumentFragment();');
const journalEnd = source.indexOf('journalLocationButton.disabled = false;', journalStart);
assert.ok(journalStart >= 0 && journalEnd > journalStart, 'Journal location options use replaceChildren.');
const journal = source.slice(journalStart, journalEnd);
assert.ok(journal.includes("for (const location of plantLocations) {"));
assert.ok(journal.includes("journalLocationOptions.append(option);"));
assert.ok(journal.includes("locationMenu.replaceChildren(journalLocationOptions);"));
assert.ok(!journal.includes("plantLocations.map("));
assert.ok(journal.includes("document.createDocumentFragment()"));
assert.ok(journal.includes("document.createElement('button')"));
assert.ok(journal.includes("option.setAttribute('role', 'option')"));
assert.ok(journal.includes('option.dataset.journalLocation = location;'));
assert.ok(journal.includes('option.textContent = location;'));
assert.ok(!journal.includes('innerHTML') && !journal.includes('escapeHtml(location)'));

const alphabetStart = source.indexOf("const alphabetButtons = document.createDocumentFragment();");
const alphabetEnd = source.indexOf("alphabet.classList.toggle('hidden'", alphabetStart);
assert.ok(alphabetStart >= 0 && alphabetEnd > alphabetStart, 'Plant library alphabet uses replaceChildren.');
const alphabet = source.slice(alphabetStart, alphabetEnd);
assert.ok(alphabet.includes("const createAlphabetButton = letter => {"));
assert.ok(alphabet.includes("alphabetButtons.append(createAlphabetButton('ALL'));"));
assert.ok(alphabet.includes("for (const letter of sortedLetters) {"));
assert.ok(alphabet.includes("alphabetButtons.append(createAlphabetButton(letter));"));
assert.ok(alphabet.includes("alphabet.replaceChildren(alphabetButtons);"));
assert.ok(!alphabet.includes("sortedLetters.map("));
assert.ok(alphabet.includes("document.createDocumentFragment()"));
assert.ok(alphabet.includes("document.createElement('button')"));
assert.ok(alphabet.includes('button.dataset.myPlantLibraryLetter = letter;'));
assert.ok(alphabet.includes("button.setAttribute('aria-pressed', String(myPlantLibraryLetterFilter === letter));"));
assert.ok(alphabet.includes('button.textContent = letter === \'ALL\' ? \'All\' : letter;'));
assert.ok(!alphabet.includes('innerHTML'));

console.log('DOM data-driven location controls audit passed.');
