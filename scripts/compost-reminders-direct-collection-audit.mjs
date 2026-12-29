import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("async function togglePlantArchive(id)");
const end = app.indexOf("function promptDeletePlant(id)", start);
assert.ok(start >= 0 && end > start, "Plant compost/restore handler must exist.");
const source = app.slice(start, end);
const collectionStart = source.indexOf("const remindersToDeactivate = [];");
const collectionEnd = source.indexOf("if (isBeingComposted) {", collectionStart);
assert.ok(collectionStart >= 0 && collectionEnd > collectionStart, "Compost reminder collection must precede archive state mutation.");
const collection = source.slice(collectionStart, collectionEnd);
assert.ok(collection.includes("if (isBeingComposted && Array.isArray(plant.logs))") &&
  collection.includes("for (const log of plant.logs)") &&
  collection.includes("if (log.type === 'Feed' && log.feedReminderDate) remindersToDeactivate.push(log);"),
  "Only dated Feed reminders must be collected in one direct pass when composting.");
assert.ok(!collection.includes(".filter("), "Compost reminder collection must not allocate an intermediate filtered array.");
assert.ok(source.includes("log.feedReminderDate = '';") &&
  source.includes("log.feedReminderMode = 'once';"),
  "All collected reminder schedules must still be deactivated and reset to once.");
assert.ok(source.includes("Promise.all(remindersToDeactivate.map(async log => {") &&
  source.includes("syncLogToCloud(plant.id, log)") &&
  source.includes("saveFeedReminder(plant, log, requestedUserId, requestedClient)"),
  "Every deactivated reminder must retain its cloud journal and email queue synchronisation.");

console.log("Compost feed reminders are collected in one direct pass without changing deactivation or sync behaviour.");
