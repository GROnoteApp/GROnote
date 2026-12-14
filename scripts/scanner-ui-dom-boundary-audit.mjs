import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
function section(startMarker, endMarker, label) {
  const start = app.indexOf(startMarker);
  assert.notEqual(start, -1, "Missing " + label + " start marker.");
  const end = app.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, "Missing " + label + " end marker.");
  return app.slice(start, end);
}

const preferenceUi = section(
  "function applyScannerPreference()",
  "function closeScannerPreferenceSavedModal()",
  "scanner preference UI"
);
assert.ok(preferenceUi.includes("markup: '<img src=\"https://commons.wikimedia.org/wiki/Special:FilePath/NFC_logo.svg"),
  "Scanner header NFC icon must use its fixed trusted image template.");
assert.ok(preferenceUi.includes("markup: '<i class=\"fa-solid fa-qrcode"),
  "Scanner header QR icon must use its fixed trusted icon template.");
assert.ok(preferenceUi.includes("headerScannerIcon.innerHTML = scannerModeDetails.markup"),
  "The header icon must use only the fixed scanner-mode template.");
assert.ok(preferenceUi.includes("scannerTabIcon.innerHTML = preference === 'nfc'"),
  "The scanner tab icon must select from its fixed NFC/QR templates.");
assert.ok(preferenceUi.includes("'<img src=\"https://commons.wikimedia.org/wiki/Special:FilePath/NFC_logo.svg") &&
  preferenceUi.includes("'<i class=\"fa-solid fa-qrcode"),
  "The scanner tab must retain the fixed NFC and QR markup.");
assert.ok(!preferenceUi.includes("${") &&
  !/innerHTML\s*=\s*[^;]*(?:appSettings|currentPlant|\.name|\.value)/.test(preferenceUi),
  "Account, plant, or preference data must not be interpolated into scanner icon HTML.");

const nfcControls = section(
  "async function stopNfcScan()",
  "function openScannedPlantCode(value, source)",
  "NFC control rendering"
);
assert.ok(nfcControls.includes("button.innerHTML = '<img src=") &&
  nfcControls.includes("Start NFC Scan"),
  "The idle NFC button must use its fixed trusted icon template.");
assert.ok(nfcControls.includes("Scanning…"),
  "The active NFC button must use its fixed trusted icon template.");
assert.ok(!/innerHTML\s*=\s*(?:[^'"][^;]*\+|\x60)/.test(nfcControls),
  "NFC button HTML must not be built from dynamic values.");

const statusUi = section(
  "function setNfcStatus(message, isError = false)",
  "function nfcSupportMessage()",
  "scanner status rendering"
);
assert.ok(statusUi.includes("el.textContent = message"),
  "NFC status messages must be rendered as text.");
assert.ok(statusUi.includes("formStatus.textContent = message"),
  "Plant-form scanner status messages must be rendered as text.");
assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(statusUi),
  "Scanner status messages must never enter an HTML parsing sink.");

const qrUi = section(
  "async function startQrScan(purpose = 'journal')",
  "function stopQrCameraOnly()",
  "QR status rendering"
);
assert.ok(qrUi.includes("status.textContent = err && err.name === 'NotAllowedError'"),
  "QR camera errors must be displayed through textContent.");
assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(qrUi),
  "QR status/error data must not enter an HTML parsing sink.");

console.log("Scanner UI DOM-boundary audit passed (fixed icon templates, text-only status/error rendering, and no dynamic scanner HTML).");
