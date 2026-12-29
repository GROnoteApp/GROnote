import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("const reminderParts = String(reminderLog.feedReminderDate).split('-');");
const end = app.indexOf("if (Number.isNaN(reminderDate.getTime())) continue;", start);
assert.ok(start >= 0 && end > start, "Feed reminder date parsing must exist in the plant collection render pass.");
const parsing = app.slice(start, end);

for (const expected of [
  "const reminderYear = Number(reminderParts[0]);",
  "const reminderMonth = Number(reminderParts[1]);",
  "const reminderDayOfMonth = Number(reminderParts[2]);",
  "const hasCalendarDateParts = reminderParts.length === 3",
  "Number.isFinite(reminderYear)",
  "Number.isFinite(reminderMonth)",
  "Number.isFinite(reminderDayOfMonth)",
  "new Date(reminderYear, reminderMonth - 1, reminderDayOfMonth)",
  "new Date(reminderLog.feedReminderDate)"
]) {
  assert.ok(parsing.includes(expected), "Missing direct feed reminder date parsing requirement: " + expected);
}
assert.ok(!parsing.includes(".map(Number)") && !parsing.includes(".every(Number.isFinite)"),
  "Feed reminder date parsing must not allocate a mapped array or run a separate array validation pass.");
console.log("Feed reminder dates are parsed and validated without intermediate mapped arrays.");
