import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const weatherStart = app.indexOf("async function createWeeklyOutdoorWeatherLogs()");
const weatherEnd = app.indexOf("\n        function toggleMultisowFields()", weatherStart);
assert.ok(weatherStart >= 0 && weatherEnd > weatherStart, "Weekly outdoor weather processing boundaries must exist.");
const weather = app.slice(weatherStart, weatherEnd);

const sampleStart = weather.indexOf("const weatherSampleNow = Date.now();");
const sampleEnd = weather.indexOf("if (!sampleCount)", sampleStart);
assert.ok(sampleStart >= 0 && sampleEnd > sampleStart, "Hourly weather sample processing must exist.");
const sampling = weather.slice(sampleStart, sampleEnd);
assert.ok(sampling.includes("for (let index = 0; index < times.length; index++)") && !sampling.includes("times.forEach("),
  "Hourly weather samples must use direct indexed iteration.");
assert.ok(sampling.includes("temperatures[index]") && sampling.includes("humidities[index]") &&
  sampling.includes("sampleCount++") && sampling.includes("if (temperature > highestTemperature)") &&
  sampling.includes("if (temperature < lowestTemperature)") && sampling.includes("if (humidity > highestHumidity)") &&
  sampling.includes("if (humidity < lowestHumidity)") && sampling.includes("if (timestamp < earliestTimestamp)") &&
  sampling.includes("if (timestamp > latestTimestamp)") && !sampling.includes("samples.push("),
  "Hourly readings must remain aligned while summary extrema and date bounds are accumulated without retaining a sample array.");
assert.ok(sampling.includes("timestamp <= weatherSampleNow"),
  "The current-time boundary must be captured once for the sample pass.");

const plantStart = weather.indexOf("const existingWeatherLogIds = new Map();");
const plantEnd = weather.indexOf("saveLocalPlantsForCurrentUser(plants);", plantStart);
assert.ok(plantStart >= 0 && plantEnd > plantStart, "Outdoor plant journal preparation must exist.");
const plantPass = weather.slice(plantStart, plantEnd);
assert.ok(!plantPass.includes("outdoorPlants.forEach(") &&
  plantPass.includes("const existingWeatherLogIds = new Map();") &&
  plantPass.includes("existingWeatherLogIds.set(plant, plantLogIds);") &&
  plantPass.includes("const plantLogIds = existingWeatherLogIds.get(plant);") &&
  plantPass.includes("if (plantLogIds.has(logId)) continue;"),
  "Existing weekly summary entries must skip only the current plant using its own indexed log IDs.");
assert.ok(plantPass.includes("plant.logs.unshift(log)") && plantPass.includes("newLogs.push({ plantId: plant.id, log })"),
  "New weekly summary entries must still be prepended and queued for cloud sync.");
assert.ok(!plantPass.includes("return;"), "The direct plant loop must not retain callback-style early returns.");

console.log("Weekly outdoor weather sampling and journal preparation use direct iteration with preserved sample and duplicate-log behaviour.");
