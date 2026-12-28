import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function formatGrowthLogText(text, type) {");
const end = app.indexOf("function getJournalUsageTotals(plant)", start);
assert.ok(start >= 0 && end > start, "Growth log formatter must exist.");
const formatterSource = app.slice(start, end);
assert.ok(formatterSource.includes("for (const rule of NUTRIENT_BRAND_FORMAT_RULES) {") &&
  formatterSource.includes("formatted = formatted.replaceAll(rule.searchText, () => rule.replacement);"),
  "Cached brand rules must use direct iteration and literal callback replacements.");
assert.ok(!formatterSource.includes(".forEach(") &&
  !formatterSource.includes(".split(rule.searchText).join(rule.replacement)"),
  "Formatting must avoid callback iteration and temporary split/join arrays.");

const rules = [
  {searchText:"Canna:",replacement:"<strong>Canna:</strong>"},
  {searchText:"Growth Technology - Clonex Series:",replacement:"<strong>Growth Technology - Clonex Series:</strong>"},
  {searchText:"Brand &amp; Co:",replacement:"<strong>Brand &amp; Co:</strong>"}
];
const escapeHtml = value => String(value).replace(/&/g,"&amp;").replace(/</g,"&lt;")
  .replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
const optimized = vm.runInNewContext(
  "const NUTRIENT_BRAND_FORMAT_RULES = rules;\n" +
  "const escapeHtml = escape;\n" + formatterSource + "\nformatGrowthLogText",
  {rules,escape:escapeHtml}
);
function legacy(text,type) {
  let sourceText=String(text||"").replace(/\\n/g,"\n");
  const logType=String(type||"").toLowerCase();
  if(logType==="water") sourceText=sourceText.split(/\r?\n/).filter(line=>!/^[\\s]*(?:Watering can filled with|Filled tank with)\\s+[\\d.]+\\s+.+?(?:\\s+pure water)?\\.?\\s*$/i.test(line)).join("\n");
  else if(logType==="feed") sourceText=sourceText.split(/\r?\n/).filter(line=>!/^[\\s]*Tank fill volume:\\s*[\\d.]+\\s+.+?\\.?\\s*$/i.test(line)).join("\n");
  let formatted=escapeHtml(sourceText);
  for(const rule of rules) formatted=formatted.split(rule.searchText).join(rule.replacement);
  return formatted;
}
const fixtures=[
  ["Canna: 5 ml/L\nGrowth Technology - Clonex Series: Clonex Rooting Gel","Feed"],
  ["Watered today\nWatering can filled with 2 L pure water\nCanna: 5 ml/L","Water"],
  ["Tank fill volume: 10 L\nBrand & Co: nutrient\n<script>alert(1)</script>","Feed"],
  ["No brand matches\nPlain journal note","Growth"],
  ["Canna: Canna: Canna:","Growth"],
  ["", "Growth"]
];
for(const [value,type] of fixtures) assert.equal(optimized(value,type),legacy(value,type),
  "Formatted journal text must remain identical for " + type + " fixture.");
console.log("Journal nutrient-brand formatting uses direct literal replacements and matches the prior output.");
