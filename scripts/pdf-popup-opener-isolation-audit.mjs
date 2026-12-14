import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function downloadPlantJournalPDF(plantId) {");
const end = app.indexOf("\n        function closeJournalModal()", start);
assert.ok(start >= 0, "Plant journal PDF export must remain available.");
assert.ok(end > start, "PDF export function boundary must remain available.");

const source = app.slice(start, end);
const popupGuard = source.indexOf("if (!printWindow)");
const openerIsolation = source.indexOf("printWindow.opener = null;");
const documentOpen = source.indexOf("printWindow.document.open();");
const documentWrite = source.indexOf("printWindow.document.write(html);");
const documentClose = source.indexOf("printWindow.document.close();");

assert.ok(popupGuard >= 0, "The popup-blocked fallback must remain intact.");
assert.ok(openerIsolation > popupGuard, "Detach the popup only after confirming it opened.");
assert.ok(documentOpen > openerIsolation, "Detach the opener before opening the print document.");
assert.ok(documentWrite > documentOpen, "Write the generated PDF document after opener isolation.");
assert.ok(documentClose > documentWrite, "Close the document stream after writing.");
assert.equal((source.match(/printWindow\.opener\s*=\s*null\s*;/g) || []).length, 1,
  "The PDF window must have one explicit opener-isolation assignment.");

console.log("Plant journal PDF popup opener-isolation audit passed.");
