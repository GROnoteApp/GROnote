import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function formatGrowthLogText(text, type) {");
const end = app.indexOf("function getJournalUsageTotals(plant)", start);
assert.ok(start >= 0 && end > start, "Growth log formatter must exist.");
const formatterSource = app.slice(start, end);

assert.ok(formatterSource.includes("const removableLinePattern = logType === 'water'") &&
  formatterSource.includes(": logType === 'feed'"),
  "Water and feed entries must select their existing line-removal rules.");
assert.ok(formatterSource.includes("const lines = sourceText.split(/\\r?\\n/);") &&
  formatterSource.includes("for (let index = 0; index < lines.length; index++) {") &&
  formatterSource.includes("if (removableLinePattern.test(line)) continue;") &&
  formatterSource.includes("lines[retainedLineCount++] = line;") &&
  formatterSource.includes("lines.length = retainedLineCount;") &&
  formatterSource.includes("sourceText = lines.join('\\n');"),
  "Filtered lines must be compacted in place before joining.");
assert.ok(!formatterSource.includes(".filter(") &&
  !formatterSource.includes("sourceText.split(/\\r?\\n/).filter"),
  "Line filtering must not allocate a second filtered array.");

const rules = [{searchText:"Canna:",replacement:"<strong>Canna:</strong>"}];
const escapeHtml = value => String(value).replace(/&/g,"&amp;").replace(/</g,"&lt;")
  .replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
const optimized = vm.runInNewContext(
  "const NUTRIENT_BRAND_FORMAT_RULES = rules;\nconst escapeHtml = escape;\n" +
  formatterSource + "\nformatGrowthLogText",
  {rules,escape:escapeHtml}
);
function legacy(text,type) {
  let sourceText=String(text||"").replace(/\\n/g,"\n");
  const logType=String(type||"").toLowerCase();
  if(logType==="water") {
    sourceText=sourceText.split(/\r?\n/)
      .filter(line=>!/^\s*(?:Watering can filled with|Filled tank with)\s+[\d.]+\s+.+?(?:\s+pure water)?\.?\s*$/i.test(line))
      .join("\n");
  } else if(logType==="feed") {
    sourceText=sourceText.split(/\r?\n/)
      .filter(line=>!/^\s*Tank fill volume:\s*[\d.]+\s+.+?\.?\s*$/i.test(line))
      .join("\n");
  }
  let formatted=escapeHtml(sourceText);
  for(const rule of rules) formatted=formatted.split(rule.searchText).join(rule.replacement);
  return formatted;
}
const fixtures=[
  ["Watered today\nWatering can filled with 2 L pure water\nCanna: 5 ml/L","Water"],
  ["Filled tank with 3.5 L water\n\nPlant watered\n","water"],
  ["Tank fill volume: 10 L\nCanna: 5 ml/L\nFeed applied","Feed"],
  ["Tank fill volume: 10 L\r\n\r\nFeed applied\r\n","feed"],
  ["Tank fill volume: 10 L","Feed"],
  ["Watering can filled with 1 L pure water","Water"],
  ["Tank fill volume: 10 L\nWatering can filled with 1 L water","Growth"],
  ["literal \\n sequence\nordinary line","Growth"],
  ["<script>alert(1)</script>\nCanna: 2 ml/L","Feed"]
];
for(const [value,type] of fixtures) assert.equal(optimized(value,type),legacy(value,type),
  "Formatted output must remain identical for " + type + " fixture.");
console.log("Journal water/feed line filtering compacts the split array in place and preserves formatter output.");
