import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const functionsRoot = "supabase/functions";
const directories = readdirSync(functionsRoot, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)
  .sort();
const entryPoints = directories
  .map(name => join(functionsRoot, name, "index.ts"))
  .filter(path => existsSync(path));
assert.ok(entryPoints.length >= 8, "The outbound-fetch audit must discover the deployed Edge Function surface.");

// Extract one invocation using balanced delimiters. Unlike a fixed-size source
// window, this cannot borrow redirect/timeout options from a later fetch call.
function extractCallArguments(source, openIndex) {
  let depth = 1;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = openIndex + 1; index < source.length; index++) {
    const char = source[index];
    const next = source[index + 1];
    if (lineComment) {
      if (char === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === "*" && next === "/") { blockComment = false; index++; }
      continue;
    }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (char === "\\") { escaped = true; continue; }
      if (char === quote) quote = null;
      continue;
    }
    if (char === "/" && next === "/") { lineComment = true; index++; continue; }
    if (char === "/" && next === "*") { blockComment = true; index++; continue; }
    if (char === "'" || char === '"' || char === "`") { quote = char; continue; }
    if (char === "(" || char === "[" || char === "{") depth++;
    if (char === ")" || char === "]" || char === "}") {
      depth--;
      if (depth === 0) return source.slice(openIndex + 1, index);
    }
  }
  return null;
}

function splitTopLevelArguments(argumentsSource) {
  const parts = [];
  let start = 0;
  let round = 0;
  let square = 0;
  let curly = 0;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < argumentsSource.length; index++) {
    const char = argumentsSource[index];
    const next = argumentsSource[index + 1];
    if (lineComment) { if (char === "\n") lineComment = false; continue; }
    if (blockComment) {
      if (char === "*" && next === "/") { blockComment = false; index++; }
      continue;
    }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (char === "\\") { escaped = true; continue; }
      if (char === quote) quote = null;
      continue;
    }
    if (char === "/" && next === "/") { lineComment = true; index++; continue; }
    if (char === "/" && next === "*") { blockComment = true; index++; continue; }
    if (char === "'" || char === '"' || char === "`") { quote = char; continue; }
    if (char === "(") round++;
    else if (char === ")") round--;
    else if (char === "[") square++;
    else if (char === "]") square--;
    else if (char === "{") curly++;
    else if (char === "}") curly--;
    else if (char === "," && round === 0 && square === 0 && curly === 0) {
      parts.push(argumentsSource.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(argumentsSource.slice(start).trim());
  return parts;
}

function maskCommentsAndStrings(source) {
  const masked = [...source];

  const blank = (start, end) => {
    for (let index = start; index < end; index++) {
      if (masked[index] !== "\n") masked[index] = " ";
    }
  };

  function skipQuotedString(start, quote) {
    let index = start + 1;
    while (index < source.length) {
      if (source[index] === "\\\\") { index += 2; continue; }
      if (source[index] === quote) return index + 1;
      index++;
    }
    return source.length;
  }

  function skipLineComment(start) {
    const newline = source.indexOf("\n", start + 2);
    return newline === -1 ? source.length : newline;
  }

  function skipBlockComment(start) {
    const end = source.indexOf("*/", start + 2);
    return end === -1 ? source.length : end + 2;
  }

  function skipTemplateExpression(start) {
    let depth = 1;
    let index = start;
    while (index < source.length) {
      const char = source[index];
      const next = source[index + 1];
      if (char === "'" || char === '"') { index = skipQuotedString(index, char); continue; }
      if (char === "`") { index = skipTemplateLiteral(index); continue; }
      if (char === "/" && next === "/") { index = skipLineComment(index); continue; }
      if (char === "/" && next === "*") { index = skipBlockComment(index); continue; }
      if (char === "{") depth++;
      else if (char === "}" && --depth === 0) return index + 1;
      index++;
    }
    return source.length;
  }

  function skipTemplateLiteral(start) {
    let index = start + 1;
    while (index < source.length) {
      const char = source[index];
      if (char === "\\\\") { index += 2; continue; }
      if (char === "`") return index + 1;
      if (char === "$" && source[index + 1] === "{") {
        index = skipTemplateExpression(index + 2);
        continue;
      }
      index++;
    }
    return source.length;
  }

  let index = 0;
  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];
    if (char === "/" && next === "/") {
      const end = skipLineComment(index);
      blank(index, end);
      index = end;
      continue;
    }
    if (char === "/" && next === "*") {
      const end = skipBlockComment(index);
      blank(index, end);
      index = end;
      continue;
    }
    if (char === "'" || char === '"') {
      const end = skipQuotedString(index, char);
      const token = source.slice(index, end);
      if (!/^(['"])error\\1$/.test(token)) blank(index, end);
      index = end;
      continue;
    }
    if (char === "`") {
      const end = skipTemplateLiteral(index);
      blank(index, end);
      index = end;
      continue;
    }
    index++;
  }
  return masked.join("");
}
function inspectFetchCalls(source) {
  const violations = [];
  // Include optional-chained and explicitly qualified fetch calls so syntax
  // variations cannot bypass redirect and timeout enforcement.
  const matches = [...source.matchAll(/\b(?:globalThis\s*\.\s*)?fetch\s*(?:\?\.)?\s*\(/g)];
  for (const match of matches) {
    const openIndex = match.index + match[0].lastIndexOf("(");
    const callArguments = extractCallArguments(source, openIndex);
    const line = source.slice(0, match.index).split("\n").length;
    if (callArguments === null) {
      violations.push("line " + line + ": fetch invocation has unbalanced delimiters");
      continue;
    }
    const args = splitTopLevelArguments(callArguments);
    const options = maskCommentsAndStrings(args[1] || "");
    if (!/\bredirect\s*:\s*["']error["']/.test(options)) {
      violations.push("line " + line + ": fetch must reject redirects explicitly in its own options argument");
    }
    if (!/\bsignal\s*:\s*AbortSignal\.timeout\(\s*[A-Z0-9_]+\s*\)/.test(options)) {
      violations.push("line " + line + ": fetch must use an explicit AbortSignal timeout constant in its own options argument");
    }
  }
  return { count: matches.length, violations };
}

const fixtures = [
  { source: 'fetch("https://example.test", { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) })', valid: true },
  { source: 'fetch?.("https://example.test", { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) })', valid: true },
  { source: 'globalThis.fetch("https://example.test", { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) })', valid: true },
  { source: 'globalThis.fetch?.("https://example.test")', valid: false },
  { source: 'fetch("https://example.test", { signal: AbortSignal.timeout(TIMEOUT_MS) })', valid: false },
  { source: 'fetch("https://example.test", { redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) })', valid: false },
  { source: 'fetch("https://example.test")', valid: false },
  // A later safe request must never satisfy an earlier unsafe request.
  { source: 'fetch("https://unsafe.example"); fetch("https://safe.example", { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) })', valid: false },
  // Nested commas and braces must not split the options object incorrectly.
  { source: 'fetch(url, { headers: { "x-test": "a,b" }, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) })', valid: true },
  // Options belonging to a nested fetch are not options for the outer call.
  { source: 'fetch(makeUrl(fetch(url, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) })))', valid: false },
  // Comments and string values must not impersonate real option properties.
  { source: 'fetch(url, { /* redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) */ })', valid: false },
  { source: 'fetch(url, { note: "redirect: error signal: AbortSignal.timeout(TIMEOUT_MS)" })', valid: false },
  { source: 'fetch(url, { redirect: "follow", /* redirect: "error" */ signal: AbortSignal.timeout(TIMEOUT_MS) })', valid: false },
  // Template literal text and nested interpolation cannot impersonate fetch options.
  { source: 'fetch(url, { note: `redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS)` })', valid: false },
  { source: 'fetch(url, { note: `${`redirect: "error" signal: AbortSignal.timeout(TIMEOUT_MS)`}` })', valid: false },
  { source: 'fetch(url, { redirect: "error", note: `signal: AbortSignal.timeout(TIMEOUT_MS)`, signal: AbortSignal.timeout(TIMEOUT_MS) })', valid: true }
];
for (const fixture of fixtures) {
  const result = inspectFetchCalls(fixture.source);
  assert.equal(result.violations.length === 0, fixture.valid, "Outbound fetch boundary self-test failed: " + fixture.source);
}

let totalFetches = 0;
const failures = [];
for (const path of entryPoints) {
  const result = inspectFetchCalls(readFileSync(path, "utf8"));
  totalFetches += result.count;
  for (const violation of result.violations) failures.push(path + ": " + violation);
}
assert.ok(totalFetches >= 8, "The outbound-fetch audit must cover the expected external request surface.");
assert.deepEqual(failures, [], "Unsafe outbound Edge Function fetches found.\n" + failures.join("\n"));

console.log("Edge Function outbound-fetch boundary audit passed (" + entryPoints.length +
  " handlers; " + totalFetches + " fetch calls use redirect rejection and explicit timeouts).");
