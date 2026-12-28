import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("async function createWeeklyOutdoorWeatherLogs()");
const end = app.indexOf("\n        function toggleMultisowFields()", start);
assert.ok(start >= 0 && end > start, "Weekly outdoor weather processing boundaries must exist.");
const weather = app.slice(start, end);

const locationStart = weather.indexOf("const outdoorLocationSet = new Set();");
const plantStart = weather.indexOf("const outdoorPlants = [];", locationStart);
const plantEnd = weather.indexOf("if (!outdoorPlants.length) return;", plantStart);
assert.ok(locationStart >= 0 && plantStart > locationStart && plantEnd > plantStart,
  "Outdoor location membership and plant selection must be prepared before the empty-list guard.");
const selection = weather.slice(locationStart, plantEnd);

assert.ok(selection.includes("for (const location of plantLocations)") &&
  selection.includes("if (locationTypes[location] === 'outdoor') outdoorLocationSet.add(location)"),
  "Only configured outdoor locations must enter the membership set.");
assert.ok(selection.includes("for (const plant of plants)") &&
  selection.includes("outdoorLocationSet.has((plant.location || '').trim())") &&
  selection.includes("outdoorPlants.push(plant)"),
  "Plants must be selected in their original order using trimmed location membership.");
assert.ok(!selection.includes("plantLocations.filter(") &&
  !selection.includes("plants.filter(") &&
  !selection.includes("outdoorLocations.includes("),
  "Weekly weather preparation must avoid intermediate filter arrays and repeated linear location membership scans.");

console.log("Weekly outdoor weather plant selection uses one location index and one ordered plant pass.");
