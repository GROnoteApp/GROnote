import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('app.js', 'utf8');
const libraryStart = app.indexOf('const NUTRIENT_BRANDS_LIBRARY = [');
const libraryEnd = app.indexOf('\n        ];', libraryStart);
const cacheStart = app.indexOf('const NUTRIENT_BRAND_FORMAT_RULES = Object.freeze(', libraryEnd);
const formatterStart = app.indexOf('function formatGrowthLogText(text, type)', cacheStart);
const formatterEnd = app.indexOf('function getJournalUsageTotals(plant)', formatterStart);
assert.ok(libraryStart >= 0 && libraryEnd > libraryStart && cacheStart > libraryEnd &&
  formatterStart > cacheStart && formatterEnd > formatterStart,
  'Static nutrient brand formatting rules must be cached after the library and before journal formatting.');

const cache = app.slice(cacheStart, formatterStart);
assert.ok(cache.includes('NUTRIENT_BRANDS_LIBRARY.map(item => {'),
  'Every configured nutrient brand must have a cached formatting rule.');
assert.ok(cache.includes('const escapedBrand = escapeHtml(item.brand);'),
  'Brand labels must be HTML-escaped when the cache is created.');
assert.ok(cache.includes('searchText: escapedBrand + \':\'') &&
  cache.includes("replacement: '<strong>' + escapedBrand + ':</strong>'"),
  'Cached rules must preserve the exact escaped brand match and emphasis markup.');

const formatter = app.slice(formatterStart, formatterEnd);
assert.ok(formatter.includes('for (const rule of NUTRIENT_BRAND_FORMAT_RULES) {'),
  'Journal formatting must consume the cached rules.');
assert.ok(formatter.includes('formatted = formatted.replaceAll(rule.searchText, () => rule.replacement);'),
  'Journal formatting must preserve the existing literal brand replacement behaviour.');
assert.ok(!formatter.includes('NUTRIENT_BRANDS_LIBRARY.forEach') &&
  !formatter.includes('escapeHtml(item.brand)'),
  'Each journal entry must not rebuild escaped brand labels.');

console.log('Journal formatting reuses precomputed escaped nutrient brand rules.');
