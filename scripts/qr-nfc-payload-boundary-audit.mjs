import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const section = (startMarker, endMarker) => {
  const start = app.indexOf(startMarker);
  assert.notEqual(start, -1, "Missing source marker: " + startMarker);
  const end = app.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, "Missing end marker: " + endMarker);
  return app.slice(start, end);
};

const scannedCode = section(
  "function openScannedPlantCode(value, source)",
  "async function loadQrDecoder()"
);
assert.match(scannedCode, /const rawValue = String\(value \|\| ''\)\.trim\(\)/,
  "Scanner input must be normalized as a string before processing.");
assert.match(scannedCode, /rawValue\.match\(\/\^GROnote:\(\[A-Za-z0-9_-\]\+\)\$\//,
  "Only the explicit GROnote tag format may be interpreted as an internal plant ID.");
assert.match(scannedCode, /journalPlant\.qrCodeValue = rawValue/,
  "Non-GROnote QR payloads must remain opaque data when linked to a journal.");
assert.match(scannedCode, /pendingValue\.value = rawValue/,
  "A scanned QR payload must enter the form as a value, not markup.");
assert.match(scannedCode, /rawValue\.slice\(0, 90\)/,
  "The pending-link status preview must remain length-limited.");
assert.doesNotMatch(scannedCode, /(?:rawValue|value)[^;\\n]*\\.(?:innerHTML|outerHTML)\\s*=|\\.(?:innerHTML|outerHTML)\\s*=[^;\\n]*(?:rawValue|value)|insertAdjacentHTML\\s*\\([^;\\n]*(?:rawValue|value)/,
  "Untrusted scanner payloads must never be interpolated into HTML.");
assert.doesNotMatch(scannedCode, /(?:window\.)?open\s*\(|location\.(?:href|assign|replace)\s*=|\.src\s*=|\.href\s*=/,
  "Scanned payloads must not navigate, open windows, or become resource URLs.");
assert.match(scannedCode, /status\.textContent\s*=\s*'This QR code is already linked to ' \+ alreadyLinkedPlant\.name/,
  "Plant names in duplicate-code feedback must remain text-only.");
assert.match(scannedCode, /linkStatus\.textContent\s*=/,
  "The scanned payload preview must be rendered through textContent.");

const nfcReader = section(
  "async function startNfcScan()",
  "function openScannedPlantCode(value, source)"
);
assert.match(nfcReader, /if \(controller\.signal\.aborted\) return/,
  "Aborted NFC readers must ignore late reading events.");
assert.match(nfcReader, /record\.recordType === 'text'/,
  "NFC scanning must consume text records only.");
assert.match(nfcReader, /new TextDecoder\(record\.encoding \|\| 'utf-8'\)\.decode\(record\.data\)/,
  "NFC text records must be decoded using their declared encoding.");
assert.match(nfcReader, /openScannedPlantCode\(value, 'NFC tag'\)/,
  "NFC input must pass through the shared scanner payload boundary.");

const qrDecoder = section(
  "async function scanQrFrame()",
  "async function writePlantNfcTag()"
);
assert.match(qrDecoder, /openScannedPlantCode\(value, 'QR code'\)/,
  "Decoded QR input must pass through the shared scanner payload boundary.");
assert.match(qrDecoder, /if \(activeQrStream\) activeQrFrame = requestAnimationFrame\(scanQrFrame\)/,
  "The scanner loop must continue only while the camera stream remains active.");

console.log("QR/NFC scanner payload-boundary audit passed (opaque payload handling, text-only rendering, tag-ID grammar, and reader lifecycle).");
