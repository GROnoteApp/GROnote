import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function inspectAccountDeletion(source) {
  const failures = [];
  const actionStart = source.indexOf("async function deleteAccountById");
  const actionEnd = source.indexOf('\n    if (action === "delete-user")', actionStart);
  if (actionStart < 0 || actionEnd < 0) return ["Administrator account-deletion handler is missing."];
  const handler = source.slice(actionStart, actionEnd);
  const requiredTables = ["garden_backup_runs", "feed_reminders", "plant_logs", "plants", "user_plant_locations", "gronote_usernames"];
  const tableMatch = handler.match(/for\s*\(const table of \[(.*?)\]\)/s);
  if (!tableMatch) failures.push("Account deletion must enumerate its account-owned tables explicitly.");
  else {
    for (const table of requiredTables) {
      if (!tableMatch[1].includes(JSON.stringify(table))) failures.push("Account deletion is missing table cleanup for " + table + ".");
    }
    const order = requiredTables.map(table => tableMatch[1].indexOf(JSON.stringify(table)));
    if (order.some(index => index < 0) || order.some((index, i) => i > 0 && index <= order[i - 1])) failures.push("Account-owned tables must be deleted in dependency-safe order.");
  }
  const bucketsMatch = handler.match(/for\s*\(const bucket of \[(.*?)\]\)/s);
  if (!bucketsMatch) failures.push("Account deletion must enumerate private Storage buckets explicitly.");
  else for (const bucket of ["journal-photos", "FloraScan", "garden-backups"]) {
    if (!bucketsMatch[1].includes(JSON.stringify(bucket))) failures.push("Account deletion is missing Storage cleanup for bucket " + bucket + ".");
  }
  if (!/await\s+walkFolder\(targetId\)/.test(handler)) failures.push("Storage cleanup must be scoped to the target user's folder.");
  if (!/MAX_ACCOUNT_PHOTO_OBJECTS\s*=\s*10_000/.test(source) ||
      !/paths\.length\s*>=\s*MAX_ACCOUNT_PHOTO_OBJECTS/.test(handler) ||
      !/throw new Error\("Account photo cleanup exceeds the supported object limit in " \+ bucket\)/.test(handler)) {
    failures.push("Storage cleanup must fail closed at the per-bucket photo-object limit before accumulating unbounded paths.");
  }
  if (!/storage\.remove\(batch\)/.test(handler)) failures.push("Storage cleanup must remove enumerated object paths through the Storage API.");
  if (!/entry\.id\s*===\s*null/.test(handler)) failures.push("Storage cleanup must recursively traverse nested folders.");
  if (!/if\s*\(listError\)\s*throw/.test(handler)) failures.push("Storage listing failures must stop account deletion.");
  if (!/if\s*\(storageError\)\s*throw/.test(handler)) failures.push("Storage removal failures must stop account deletion.");
  const authDelete = handler.indexOf("admin.auth.admin.deleteUser(targetId)");
  const tableDelete = handler.indexOf("admin.from(table).delete()");
  const storageDelete = handler.indexOf("storage.remove(batch)");
  if (authDelete < 0 || tableDelete < 0 || storageDelete < 0 || authDelete < tableDelete || authDelete < storageDelete) failures.push("Auth user deletion must occur only after Storage and database cleanup succeed.");
  if (!/target\.user\.app_metadata\?\.role\s*===\s*"admin"/.test(handler)) failures.push("Account deletion must reject administrator targets.");
  if (!/targetId\s*===\s*user\.id/.test(handler)) failures.push("Account deletion must prevent self-deletion by the current administrator.");
  return failures;
}

const valid = [
  'async function deleteAccountById(targetId: string) {',
  '  if (!targetId || targetId === user.id) return reply({}, 400);',
  '  const { data: target } = await admin.auth.admin.getUserById(targetId);',
  '  if (target.user.app_metadata?.role === "admin") return reply({}, 403);',
  '  const MAX_ACCOUNT_PHOTO_OBJECTS = 10_000;',
  '  for (const bucket of ["journal-photos", "FloraScan", "garden-backups"]) {',
  '    const storage = admin.storage.from(bucket);',
  '    const walkFolder = async (prefix) => {',
  '      const { data: entries, error: listError } = await storage.list(prefix);',
  '      if (listError) throw new Error("list failed");',
  '      for (const entry of entries) {',
  '        if (entry.id === null) await walkFolder(prefix + "/" + entry.name);',
  '        else {',
  '          if (paths.length >= MAX_ACCOUNT_PHOTO_OBJECTS) throw new Error("Account photo cleanup exceeds the supported object limit in " + bucket);',
  '          paths.push(prefix + "/" + entry.name);',
  '        }',
  '      }',
  '    };',
  '    await walkFolder(targetId);',
  '    const { error: storageError } = await storage.remove(batch);',
  '    if (storageError) throw new Error("remove failed");',
  '  }',
  '  for (const table of ["garden_backup_runs", "feed_reminders", "plant_logs", "plants", "user_plant_locations", "gronote_usernames"]) {',
  '    const { error } = await admin.from(table).delete().eq("user_id", targetId);',
  '    if (error) throw error;',
  '  }',
  '  const { error } = await admin.auth.admin.deleteUser(targetId);',
  '  if (error) throw error;',
  '}',
  '    if (action === "delete-user")'
].join("\n");
assert.deepEqual(inspectAccountDeletion(valid), [], "Valid account deletion fixture must pass.");
assert.ok(inspectAccountDeletion(valid.replace('"journal-photos", ', "")).some(x => x.includes("journal-photos")), "Missing Storage bucket must fail.");
assert.ok(inspectAccountDeletion(valid.replace('"feed_reminders", ', "")).some(x => x.includes("feed_reminders")), "Missing account table must fail.");
assert.ok(inspectAccountDeletion(valid.replace("await admin.auth.admin.deleteUser(targetId);", "/* deleted earlier */")).some(x => x.includes("Auth user deletion")), "Early/missing Auth deletion must fail.");
assert.ok(inspectAccountDeletion(valid.replace("await walkFolder(targetId);", "await walkFolder('');")).some(x => x.includes("target user's folder")), "Unscoped Storage traversal must fail.");
assert.ok(inspectAccountDeletion(valid.replace("paths.length >= MAX_ACCOUNT_PHOTO_OBJECTS", "paths.length > MAX_ACCOUNT_PHOTO_OBJECTS")).some(x => x.includes("object limit")), "Unbounded Storage path accumulation must fail.");

const app = readFileSync("supabase/functions/admin-users/index.ts", "utf8");
const failures = inspectAccountDeletion(app);
assert.deepEqual(failures, [], "Account deletion coverage audit failed.\n" + failures.join("\n"));
console.log("Account deletion and Storage lifecycle audit passed (5 account tables; 2 private buckets; owner-scoped recursive cleanup; Auth deletion last).");
