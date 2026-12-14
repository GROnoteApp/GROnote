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
assert.match(preferenceUi, /scannerModeDetails = preference === 'nfc'[\\s\\S]*?markup: '<img[\\s\\S]*?' : \\{ title: 'Scanning mode: QR code', markup: '<i class="fa-solid fa-qrcode/,
  "Scanner header icons must come from the two fixed, trusted NFC/QR templates.");
assert.match(preferenceUi, /headerScannerIcon\\.innerHTML = scannerModeDetails\\.markup/,
  "The header icon must use only the fixed scanner-mode template.");
assert.match(preferenceUi, /scannerTabIcon\\.innerHTML = preference === 'nfc'[\\s\\S]*?'<img[\\s\\S]*?' : '<i class="fa-solid fa-qrcode/,
  "The scanner tab icon must use fixed NFC/QR markup.");
assert.doesNotMatch(preferenceUi, /\\$\\{|innerHTML\\s*=\\s*[^;]*(?:appSettings|currentPlant|\.name|\.value)/,
  "Account, plant, or preference data must not be interpolated into scanner icon HTML.");

const nfcControls = section(
  "async function stopNfcScan()",
  "function openScannedPlantCode(value, source)",
  "NFC control rendering"
);
assert.match(nfcControls, /button\\.innerHTML = '<img[\\s\\S]*?Start NFC Scan[\\s\\S]*?';/,
  "The idle NFC button must use its fixed trusted icon template.");
assert.match(nfcControls, /button\\.innerHTML = '<img[\\s\\S]*?Scanning…[\\s\\S]*?';/,
  "The active NFC button must use its fixed trusted icon template.");
assert.doesNotMatch(nfcControls, /innerHTML\\s*=\\s*(?:[^'"][^;]*\\+|\x60)/,
  "NFC button HTML must not be built from dynamic values.");

const statusUi = section(
  "function setNfcStatus(message, isError = false)",
  "function nfcSupportMessage()",
  "scanner status rendering"
);
assert.match(statusUi, /el\\.textContent = message/,
  "NFC status messages must be rendered as text.");
assert.match(statusUi, /formStatus\\.textContent = message/,
  "Plant-form scanner status messages must be rendered as text.");
assert.doesNotMatch(statusUi, /innerHTML|outerHTML|insertAdjacentHTML/,
  "Scanner status messages must never enter an HTML parsing sink.");

const qrUi = section(
  "async function startQrScan(purpose = 'journal')",
  "function stopQrCameraOnly()",
  "QR status rendering"
);
assert.match(qrUi, /status\\.textContent = err && err\\.name === 'NotAllowedError'/,
  "QR camera errors must be displayed through textContent.");
assert.doesNotMatch(qrUi, /innerHTML|outerHTML|insertAdjacentHTML/,
  "QR status/error data must not enter an HTML parsing sink.");

console.log("Scanner UI DOM-boundary audit passed (fixed icon templates, text-only status/error rendering, and no dynamic scanner HTML).");
