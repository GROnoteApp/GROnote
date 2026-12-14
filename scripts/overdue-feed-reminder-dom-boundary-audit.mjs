import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function showOverdueFeedReminderPopup()");
const end = app.indexOf("function renderPlants()", start);
assert.ok(start >= 0 && end > start, "Overdue feed reminder popup must exist.");
const source = app.slice(start, end);

for (const requirement of [
  "Array.isArray(plant.logs) ? plant.logs : []",
  ".filter(log => log.type === 'Feed' && log.feedReminderDate)",
  "if (Number.isNaN(reminderDate.getTime())) return [];",
  "if (reminderDate.getTime() >= today.getTime()) return [];",
  "if (!overduePlants.length || document.getElementById('overdue-feed-reminder-modal')) return;",
  "document.createElement('div')",
  "modal.id = 'overdue-feed-reminder-modal'",
  'data-overdue-plant-id="${escapeHtml(plant.id)}"',
  "${escapeHtml(plant.name)}",
  "${escapeHtml(plant.date)}",
  "modal.addEventListener('click', event =>",
  "event.target.closest('[data-dismiss-overdue-feed]')",
  "event.target.closest('[data-overdue-plant-id]')",
  "const plantId = plantButton.dataset.overduePlantId;",
  "openJournalModal(plantId);",
  "modal.remove();",
  "document.body.appendChild(modal)"
]) {
  assert.ok(source.includes(requirement), "Missing overdue reminder safety requirement: " + requirement);
}

assert.doesNotMatch(source, /\son(click|error|load)\s*=/i,
  "Overdue reminder markup must not introduce inline event-handler attributes.");
assert.doesNotMatch(source, /document\.write\s*\(|insertAdjacentHTML\s*\(/,
  "Overdue reminder must not use document-level HTML injection sinks.");

console.log("Overdue feed reminder DOM boundary audit passed (validated dates, escaped plant data, duplicate-modal guard and delegated actions).");
