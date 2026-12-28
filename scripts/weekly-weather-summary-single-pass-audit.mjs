import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("async function createWeeklyOutdoorWeatherLogs()");
const end = app.indexOf("\n        function toggleMultisowFields()", start);
assert.ok(start >= 0 && end > start, "Weekly outdoor weather processing boundaries must exist.");
const weather = app.slice(start, end);
const sampleStart = weather.indexOf("let sampleCount = 0;");
const sampleEnd = weather.indexOf("const summary =", sampleStart);
assert.ok(sampleStart >= 0 && sampleEnd > sampleStart, "Weekly weather summary aggregation must exist.");
const aggregation = weather.slice(sampleStart, sampleEnd);

for (const expression of [
  "const weatherSampleNow = Date.now();",
  "for (let index = 0; index < times.length; index++)",
  "temperatures[index]",
  "humidities[index]",
  "sampleCount++",
  "if (temperature > highestTemperature)",
  "if (temperature < lowestTemperature)",
  "if (humidity > highestHumidity)",
  "if (humidity < lowestHumidity)",
  "if (timestamp < earliestTimestamp)",
  "if (timestamp > latestTimestamp)",
  "if (!sampleCount)"
]) {
  assert.ok(aggregation.includes(expression), "Weekly weather aggregation must include " + expression + ".");
}
assert.ok(!aggregation.includes("samples.push(") && !aggregation.includes(".map(sample =>"),
  "Weekly weather aggregation must not allocate a sample array or derived extrema/date arrays.");
assert.ok(aggregation.includes("new Date(earliestTimestamp).toLocaleDateString()") &&
  aggregation.includes("new Date(latestTimestamp).toLocaleDateString()"),
  "Weekly summary date bounds must come from the same validated sample pass.");

console.log("Weekly outdoor weather summary uses a single bounded-memory pass for valid readings, extrema and date bounds.");
