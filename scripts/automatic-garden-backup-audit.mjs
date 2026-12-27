import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const fn = readFileSync("supabase/functions/garden-backup/index.ts", "utf8");
const migration = readFileSync("supabase/migrations/20261227150000_add_automatic_garden_backups.sql", "utf8");
const config = readFileSync("supabase/config.toml", "utf8");
const admin = readFileSync("supabase/functions/admin-users/index.ts", "utf8");
const ui = readFileSync("scripts/garden-backup.js", "utf8");
const html = readFileSync("index.html", "utf8");
const worker = readFileSync("service-worker.js", "utf8");
const runner = readFileSync("scripts/run-security-audits.mjs", "utf8");

const checks = [
  ["register the scheduled function with gateway JWT disabled and handler authentication", config.includes("[functions.garden-backup]\nverify_jwt = false") && fn.includes('import { isCronBearerAuthorized } from "../_shared/cron-auth.js";') && fn.includes("Deno.env.get") && fn.includes("cronSecret.length < 32") && fn.includes("isCronBearerAuthorized(req, cronSecret)")],
  ["reject browser-originated requests and non-POST methods", fn.includes('if (req.headers.has("Origin"))') && fn.includes('if (req.method !== "POST")')],
  ["reject missing and weak cron credentials before privileged client creation", fn.includes("cronSecret.length < 32") && fn.indexOf("isCronBearerAuthorized(req, cronSecret)") < fn.indexOf("createClient(url, serviceKey")],
  ["enumerate accounts with bounded Auth pagination", fn.includes("MAX_AUTH_USER_PAGES = 50") && fn.includes("perPage: 200") && fn.includes("admin.auth.admin.listUsers")],
  ["scope every data-table export to one account and use bounded pagination", ["plants","plant_logs","user_plant_locations","feed_reminders"].every(t => fn.includes('"' + t + '"')) && fn.includes('.eq("user_id", userId)') && fn.includes("PAGE_SIZE = 500") && fn.includes("MAX_ROWS_PER_TABLE = 50_000")],
  ["include the Personal Plant Library without copying authentication credentials", fn.includes("user.user_metadata?.personal_plant_library") && fn.includes("personal_plant_library: library") && !/password|access_token|refresh_token/.test(fn)],
  ["validate photo paths belong to the account and cap photo counts and sizes", fn.includes("parts[0] !== userId") && fn.includes("MAX_PHOTOS_PER_USER = 500") && fn.includes("MAX_PHOTO_BYTES = 10 * 1024 * 1024") && fn.includes("MAX_PHOTO_BYTES_PER_USER = 200 * 1024 * 1024")],
  ["copy original photos from the existing private journal bucket to the separate backup bucket", fn.includes('const PHOTO_BUCKET = "journal-photos"') && fn.includes('const BACKUP_BUCKET = "garden-backups"') && fn.includes(".storage.from(PHOTO_BUCKET).download(sourcePath)") && fn.includes("backupStorage.upload(backupPath")],
  ["verify data, photos and manifest with SHA-256 after upload", fn.includes("crypto.subtle.digest") && fn.includes("verifyObject(backupStorage, dataPath") && fn.includes("verifyObject(backupStorage, backupPath") && fn.includes("verifyObject(backupStorage, manifestPath")],
  ["publish a completed run only after all snapshot objects are verified", fn.indexOf("verifyObject(backupStorage, manifestPath") < fn.indexOf('status: "completed"')],
  ["keep daily, weekly and monthly restore points and delete old objects", fn.includes("completed.slice(0, 7)") && fn.includes("weeks.size < 4") && fn.includes("months.size < 3") && fn.includes("await removePrefix(admin, row.object_prefix)")],
  ["ensure retention cleanup failures do not invalidate a verified snapshot", fn.includes("A retention cleanup failure must never invalidate a verified new snapshot.")],
  ["allow the cron-authenticated restore flow to create a one-account safety snapshot", fn.includes('if (action === "snapshot")') && fn.includes("supabase.auth.admin.getUserById(userId)") && fn.includes("createUserBackup(supabase, account.user, preserveRunId)")],
  ["preserve the chosen older snapshot while the safety snapshot is created", fn.includes("preserveRunIds: string[] = []") && fn.includes("preserveRunId ? [preserveRunId] : []") && fn.includes("preserveRunIds")],
  ["prevent concurrent per-account runs and recover stale runs", migration.includes("garden_backup_one_running_per_user") && fn.includes("STALE_RUN_MS") && fn.includes("stale_run")],
  ["store backup objects in a private bucket with no browser write access", migration.includes("'garden-backups'") && migration.includes("false") && migration.includes("revoke all on table public.garden_backup_runs from public, anon, authenticated")],
  ["limit browser access to the gardener's own backup status fields", migration.includes("private.gronote_session_security_ok()") && migration.includes("(select auth.uid()) = user_id") && migration.includes("grant select (id, user_id, created_at, completed_at, status, record_counts, photo_count, total_bytes, error_code)")],
  ["schedule a nightly UTC run using only Vault secret references", migration.includes("'45 3 * * *'") && migration.includes("flora_supabase_url") && migration.includes("flora_cron_secret") && !/Bearer\s+[A-Za-z0-9._-]{32,}/.test(migration)],
  ["remove backup objects and metadata before administrator account deletion", admin.includes('"garden-backups"') && admin.includes('"garden_backup_runs"')],
  ["show automatic backup status and retention in normal Settings", ui.includes("gr-garden-auto-backup-status") && ui.includes("gr-garden-auto-backup-refresh") && ui.includes("7 daily, 4 weekly and 3 monthly backup snapshots")],
  ["refresh the app script and service-worker cache", html.includes("./scripts/garden-backup.js?v=20261227-5") && worker.includes("'./scripts/garden-backup.js?v=20261227-5'") && worker.includes("gronote-shell-v160")],
  ["run this audit as part of the grouped security suite", runner.includes('"scripts/automatic-garden-backup-audit.mjs"')]
];

for (const [label, passed] of checks) {
  console.log((passed ? "PASS " : "FAIL ") + label);
  assert.equal(passed, true, label);
}
console.log("Automatic garden backup security audit passed (" + checks.length + " checks).");
