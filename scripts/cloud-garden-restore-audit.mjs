import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const restore = readFileSync("supabase/functions/garden-restore/index.ts", "utf8");
const backup = readFileSync("supabase/functions/garden-backup/index.ts", "utf8");
const migration = readFileSync("supabase/migrations/20261227164458_add_garden_snapshot_restore.sql", "utf8");
const config = readFileSync("supabase/config.toml", "utf8");
const cors = readFileSync("scripts/edge-function-cors-boundary-audit.mjs", "utf8");
const ui = readFileSync("scripts/garden-backup.js", "utf8");
const html = readFileSync("index.html", "utf8");
const worker = readFileSync("service-worker.js", "utf8");
const runner = readFileSync("scripts/run-security-audits.mjs", "utf8");

const checks = [
  ["require gateway JWT verification and exact GROnote origin CORS", config.includes("[functions.garden-restore]\nverify_jwt = true") && restore.includes('const allowedOrigin = "https://gronote.pages.dev"') && restore.includes('requestOrigin !== allowedOrigin')],
  ["authenticate the caller with Supabase Auth before creating the service-role client", restore.includes("authClient.auth.getUser(token)") && restore.indexOf("authClient.auth.getUser(token)") < restore.indexOf("const admin = createClient(supabaseUrl, serviceKey")],
  ["enforce a live session, verified MFA assurance and bounded restore rate limits", restore.includes("gronote_user_has_verified_mfa") && restore.includes('claims?.aal !== "aal2"') && restore.includes("gronote_admin_session_is_active") && restore.includes("consume_edge_rate_limit")],
  ["scope the selected completed snapshot to the authenticated account", restore.includes('.eq("id", snapshotRunId).eq("user_id", user.id).eq("status", "completed")') && restore.includes("objectPrefixParts[0] !== user.id") && restore.includes("objectPrefixParts[2] !== run.snapshot_id")],
  ["verify snapshot manifest, data format, record counts and SHA-256 integrity", restore.includes("GROnote Automatic Garden Backup") && restore.includes("GROnote Garden Backup Data") && restore.includes("run.data_sha256") && restore.includes("await sha256(dataBytes)")],
  ["validate every restored photo path, size and digest before writing", restore.includes("safePhotoPath(photo?.sourcePath, user.id)") && restore.includes("photo.backupPath !== expectedBackupPath") && restore.includes("await sha256(bytes) !== photo.sha256")],
  ["restore photos to unique account-owned paths without overwriting current files", restore.includes('user.id + "/restore/" + restoreId + "/"') && restore.includes("upsert: false") && restore.includes("pathMap.set(sourcePath, targetPath)")],
  ["create and verify a safety snapshot before modifying the garden", restore.includes("/functions/v1/garden-backup") && restore.includes('action: "snapshot"') && restore.includes("safetyResult?.status !== \"completed\"") && restore.indexOf("safetyResult?.status") < restore.indexOf("photoStorage.upload")],
  ["restore the Personal Plant Library while preserving other user metadata", restore.includes("personal_plant_library: snapshotData.personal_plant_library") && restore.includes("...previousMetadata") && restore.includes("rollbackMetadataError")],
  ["call the atomic server-only database restore and clean staged photos on failure", restore.includes('admin.rpc("restore_garden_snapshot_data"') && restore.includes("removeStagedPhotos(admin, stagedPaths)")],
  ["restrict the atomic SECURITY DEFINER RPC to service_role and pin search_path", migration.includes("security definer") && migration.includes("set search_path = ''") && migration.includes("revoke all on function public.restore_garden_snapshot_data(uuid, jsonb) from public, anon, authenticated") && migration.includes("grant execute on function public.restore_garden_snapshot_data(uuid, jsonb) to service_role")],
  ["validate collection ownership, limits and plant-log references before transactional replacement", migration.includes("restore_account_boundary_violation") && migration.includes("restore_collection_limit") && migration.includes("restore_plant_reference_invalid") && migration.includes("delete from public.plant_logs") && migration.includes("insert into public.plant_logs")],
  ["create safety snapshots through the cron-secret-only backup handler and pin the selected run", backup.includes('if (action === "snapshot")') && backup.includes("isCronBearerAuthorized(req, cronSecret)") && backup.includes("preserveRunIds") && backup.includes("preserveRunId ? [preserveRunId] : []")],
  ["classify the restore endpoint as browser-facing with a restricted CORS origin", cors.includes('"garden-restore"') && cors.includes("https://gronote.pages.dev")],
  ["offer retained snapshot selection, confirmation and a clear device-preferences limitation in Settings", ui.includes("gr-garden-restore-snapshot") && ui.includes("gr-garden-restore-button") && ui.includes("window.confirm") && ui.includes("Device-only preferences are not included")],
  ["invoke the restore endpoint and reload the garden only after a confirmed success", ui.includes("functions.invoke('garden-restore'") && ui.includes("data?.restored !== true") && ui.includes("window.location.reload()")],
  ["refresh the deployed and offline Settings script", html.includes("garden-backup.js?v=20261227-5") && worker.includes("garden-backup.js?v=20261227-5") && worker.includes("gronote-shell-v161")],
  ["run this restore audit as part of the grouped security suite", runner.includes('"scripts/cloud-garden-restore-audit.mjs"')]
];

for (const [label, passed] of checks) {
  console.log((passed ? "PASS " : "FAIL ") + label);
  assert.equal(passed, true, label);
}
console.log("Cloud garden snapshot restore audit passed (" + checks.length + " checks).");
