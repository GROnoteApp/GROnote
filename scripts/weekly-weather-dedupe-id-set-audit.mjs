import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("async function createWeeklyOutdoorWeatherLogs()");
const end = app.indexOf("\n        function toggleMultisowFields()", start);
assert.ok(start >= 0 && end > start, "Weekly outdoor weather processing boundaries must exist.");
const weather = app.slice(start, end);
const indexStart = weather.indexOf("const existingWeatherLogIds = new Map();");
const indexEnd = weather.indexOf("const newLogs = [];", indexStart);
const creationStart = indexEnd;
const creationEnd = weather.indexOf("saveLocalPlantsForCurrentUser(plants);", creationStart);
assert.ok(indexStart >= 0 && indexEnd > indexStart && creationEnd > creationStart,
  "Weekly weather duplicate indexing and log creation passes must exist.");
const indexBlock = weather.slice(indexStart, indexEnd);
const creationBlock = weather.slice(creationStart, creationEnd);
assert.ok(indexBlock.includes("for (const plant of outdoorPlants)") &&
  indexBlock.includes("if (!Array.isArray(plant.logs)) plant.logs = [];") &&
  indexBlock.includes("const plantLogIds = new Set();") &&
  indexBlock.includes("for (const log of plant.logs) plantLogIds.add(log.id);") &&
  indexBlock.includes("existingWeatherLogIds.set(plant, plantLogIds);"),
  "Existing log IDs must be indexed once per plant using the same strict ID values.");
assert.ok(creationBlock.includes("existingWeatherLogIds.get(plant)") &&
  creationBlock.includes("if (plantLogIds.has(logId)) continue;") &&
  creationBlock.includes("plant.logs.unshift(log);") &&
  creationBlock.includes("plantLogIds.add(logId);") &&
  creationBlock.includes("newLogs.push({ plantId: plant.id, log });"),
  "The original duplicate skip and insertion behaviour must be preserved, including duplicate detection for newly added entries.");
assert.ok(!creationBlock.includes("plant.logs.some("),
  "Weekly weather log creation must not rescan each plant's logs for every candidate.");
assert.ok(creationBlock.indexOf("plant.logs.unshift(log);") < creationBlock.indexOf("plantLogIds.add(logId);") &&
  creationBlock.indexOf("plantLogIds.add(logId);") < creationBlock.indexOf("newLogs.push({ plantId: plant.id, log });"),
  "New IDs must be indexed as soon as a log is inserted.");

console.log("Weekly outdoor weather duplicate detection indexes existing log IDs once per plant and preserves insertion behaviour.");
