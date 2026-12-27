import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { isCronBearerAuthorized } from "../_shared/cron-auth.js";
import { readLimitedRequestBody } from "../_shared/request-body.js";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const PHOTO_BUCKET = "journal-photos";
const BACKUP_BUCKET = "garden-backups";
const PAGE_SIZE = 500;
const MAX_ROWS_PER_TABLE = 50_000;
const MAX_AUTH_USER_PAGES = 50;
const MAX_PHOTOS_PER_USER = 500;
const MAX_PHOTO_BYTES_PER_USER = 200 * 1024 * 1024;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_DATA_BYTES = 50 * 1024 * 1024;
const MAX_STORAGE_OBJECTS = 10_000;
const MAX_STORAGE_FOLDERS = 10_000;
const MAX_STORAGE_DEPTH = 20;
const STALE_RUN_MS = 2 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 4096;

const jsonNoStore = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "Pragma": "no-cache",
  },
});

function safeErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String((error as { code?: unknown }).code || "");
    return /^[A-Z0-9_]{1,32}$/.test(code) ? code : "unknown";
  }
  if (error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name)) return error.name;
  return "unknown";
}

function safePhotoPath(value: unknown, userId: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("invalid_photo_path");
  const path = value.trim();
  const parts = path.split("/");
  if (parts[0] !== userId || parts.length < 2 ||
      parts.some(part => !part || part === "." || part === ".." || part.includes("\\") || /[\u0000-\u001f\u007f]/.test(part)) ||
      /^(?:https?:|data:|blob:)/i.test(path)) {
    throw new Error("invalid_photo_path");
  }
  return path;
}

function collectPhotoPaths(plants: any[], logs: any[], userId: string): string[] {
  const paths = new Set<string>();
  for (const plant of plants) {
    if (plant.custom_icon_path) paths.add(safePhotoPath(plant.custom_icon_path, userId));
  }
  for (const log of logs) {
    if (Array.isArray(log.photos)) {
      for (const photo of log.photos) {
        if (typeof photo === "string" && photo.trim()) paths.add(safePhotoPath(photo, userId));
      }
    }
  }
  const result = [...paths].sort();
  if (result.length > MAX_PHOTOS_PER_USER) throw new Error("photo_count_limit");
  return result;
}

async function readAllRows(admin: any, table: string, userId: string): Promise<any[]> {
  const rows: any[] = [];
  for (let offset = 0; offset < MAX_ROWS_PER_TABLE; offset += PAGE_SIZE) {
    const { data, error } = await admin.from(table).select("*")
      .eq("user_id", userId).range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    const page = Array.isArray(data) ? data : [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
  throw new Error("row_count_limit");
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
}

async function listPrefixObjects(storage: any, prefix: string): Promise<string[]> {
  const paths: string[] = [];
  let visitedFolders = 0;
  const walk = async (folder: string, depth: number): Promise<void> => {
    if (depth > MAX_STORAGE_DEPTH) throw new Error("storage_depth_limit");
    visitedFolders += 1;
    if (visitedFolders > MAX_STORAGE_FOLDERS) throw new Error("storage_folder_limit");
    let offset = 0;
    while (true) {
      const { data: entries, error } = await storage.list(folder, {
        limit: 100,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      if (error) throw error;
      if (!entries || entries.length === 0) break;
      for (const entry of entries) {
        const path = folder + "/" + entry.name;
        if (entry.id === null) await walk(path, depth + 1);
        else {
          if (paths.length >= MAX_STORAGE_OBJECTS) throw new Error("storage_object_limit");
          paths.push(path);
        }
      }
      if (entries.length < 100) break;
      offset += entries.length;
    }
  };
  await walk(prefix, 0);
  return paths;
}

async function removePrefix(admin: any, prefix: string): Promise<void> {
  const storage = admin.storage.from(BACKUP_BUCKET);
  const paths = await listPrefixObjects(storage, prefix);
  for (let offset = 0; offset < paths.length; offset += 100) {
    const { error } = await storage.remove(paths.slice(offset, offset + 100));
    if (error) throw error;
  }
}

function isoWeekKey(value: string): string {
  const date = new Date(value);
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((day.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  return day.getUTCFullYear() + "-W" + String(week).padStart(2, "0");
}

async function applyRetention(admin: any, userId: string, preserveRunIds: string[] = []): Promise<void> {
  const { data: rows, error } = await admin.from("garden_backup_runs")
    .select("id,created_at,object_prefix,status")
    .eq("user_id", userId).eq("status", "completed")
    .order("created_at", { ascending: false }).limit(1000);
  if (error) throw error;
  const completed = Array.isArray(rows) ? rows : [];
  const keep = new Set<string>([...preserveRunIds, ...completed.slice(0, 7).map((row: any) => row.id)]);
  const weeks = new Set<string>();
  const months = new Set<string>();
  for (const row of completed) {
    const date = new Date(row.created_at);
    const week = isoWeekKey(row.created_at);
    const month = date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0");
    if (weeks.size < 4 && !weeks.has(week)) {
      weeks.add(week);
      keep.add(row.id);
    }
    if (months.size < 3 && !months.has(month)) {
      months.add(month);
      keep.add(row.id);
    }
  }
  for (const row of completed) {
    if (keep.has(row.id)) continue;
    await removePrefix(admin, row.object_prefix);
    const { error: deleteError } = await admin.from("garden_backup_runs").delete().eq("id", row.id);
    if (deleteError) throw deleteError;
  }

  const cutoff = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data: failedRows, error: failedError } = await admin.from("garden_backup_runs")
    .select("id,object_prefix").eq("user_id", userId).in("status", ["failed", "running"])
    .lt("created_at", cutoff).limit(100);
  if (failedError) throw failedError;
  for (const row of failedRows || []) {
    if (row.object_prefix) await removePrefix(admin, row.object_prefix);
    const { error: deleteError } = await admin.from("garden_backup_runs").delete().eq("id", row.id);
    if (deleteError) throw deleteError;
  }
}

async function verifyObject(storage: any, path: string, expectedHash: string, expectedBytes: number): Promise<void> {
  const { data, error } = await storage.download(path);
  if (error || !data) throw new Error("backup_verification_download_failed");
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (bytes.byteLength !== expectedBytes || await sha256(bytes) !== expectedHash) {
    throw new Error("backup_integrity_check_failed");
  }
}

async function createUserBackup(admin: any, user: any, preserveRunId?: string): Promise<"completed" | "skipped" | "failed"> {
  const userId = user.id;
  const cutoff = new Date(Date.now() - STALE_RUN_MS).toISOString();
  const { data: staleRuns, error: staleError } = await admin.from("garden_backup_runs")
    .select("id,object_prefix").eq("user_id", userId).eq("status", "running").lt("created_at", cutoff);
  if (staleError) throw staleError;
  for (const stale of staleRuns || []) {
    if (stale.object_prefix) await removePrefix(admin, stale.object_prefix);
    const { error } = await admin.from("garden_backup_runs")
      .update({ status: "failed", completed_at: new Date().toISOString(), error_code: "stale_run" })
      .eq("id", stale.id);
    if (error) throw error;
  }

  const snapshotId = crypto.randomUUID();
  const date = new Date().toISOString();
  const datePath = date.slice(0, 10);
  const objectPrefix = userId + "/" + datePath + "/" + snapshotId;
  const { data: run, error: createError } = await admin.from("garden_backup_runs")
    .insert({ user_id: userId, snapshot_id: snapshotId, status: "running", object_prefix: objectPrefix })
    .select("id").single();
  if (createError) {
    if (createError.code === "23505") return "skipped";
    throw createError;
  }

  const backupStorage = admin.storage.from(BACKUP_BUCKET);
  try {
    const [plants, plantLogs, locations, reminders] = await Promise.all([
      readAllRows(admin, "plants", userId),
      readAllRows(admin, "plant_logs", userId),
      readAllRows(admin, "user_plant_locations", userId),
      readAllRows(admin, "feed_reminders", userId),
    ]);
    const library = Array.isArray(user.user_metadata?.personal_plant_library)
      ? user.user_metadata.personal_plant_library
      : [];
    const records = {
      format: "GROnote Garden Backup Data",
      formatVersion: 1,
      plants,
      plant_logs: plantLogs,
      user_plant_locations: locations,
      feed_reminders: reminders,
      personal_plant_library: library,
    };
    const dataBytes = new TextEncoder().encode(JSON.stringify(records));
    if (dataBytes.byteLength > MAX_DATA_BYTES) throw new Error("record_size_limit");
    const dataHash = await sha256(dataBytes);
    const dataPath = objectPrefix + "/garden-data.json";
    const { error: dataUploadError } = await backupStorage.upload(dataPath, dataBytes, {
      contentType: "application/json",
      upsert: false,
      cacheControl: "no-store",
    });
    if (dataUploadError) throw dataUploadError;
    await verifyObject(backupStorage, dataPath, dataHash, dataBytes.byteLength);
    let totalBytes = dataBytes.byteLength;

    const photoPaths = collectPhotoPaths(plants, plantLogs, userId);
    const photos: any[] = [];
    for (const sourcePath of photoPaths) {
      const { data: sourceFile, error: sourceError } = await admin.storage.from(PHOTO_BUCKET).download(sourcePath);
      if (sourceError || !sourceFile) throw new Error("source_photo_download_failed");
      const bytes = new Uint8Array(await sourceFile.arrayBuffer());
      if (!bytes.byteLength || bytes.byteLength > MAX_PHOTO_BYTES) throw new Error("photo_size_limit");
      totalBytes += bytes.byteLength;
      if (totalBytes > MAX_PHOTO_BYTES_PER_USER) throw new Error("backup_size_limit");
      const encodedPath = sourcePath.split("/").map(part => encodeURIComponent(part)).join("/");
      const backupPath = objectPrefix + "/photos/" + encodedPath;
      const photoHash = await sha256(bytes);
      const { error: photoUploadError } = await backupStorage.upload(backupPath, bytes, {
        contentType: "image/jpeg",
        upsert: false,
        cacheControl: "no-store",
      });
      if (photoUploadError) throw photoUploadError;
      await verifyObject(backupStorage, backupPath, photoHash, bytes.byteLength);
      photos.push({ sourcePath, backupPath, size: bytes.byteLength, sha256: photoHash });
    }

    const manifest = {
      format: "GROnote Automatic Garden Backup",
      formatVersion: 1,
      createdAt: date,
      accountId: userId,
      snapshotId,
      recordCounts: {
        plants: plants.length,
        plant_logs: plantLogs.length,
        user_plant_locations: locations.length,
        feed_reminders: reminders.length,
        personal_plant_library: library.length,
        photos: photos.length,
      },
      data: { path: dataPath, size: dataBytes.byteLength, sha256: dataHash },
      photos,
      retention: { daily: 7, weekly: 4, monthly: 3 },
    };
    const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
    const manifestHash = await sha256(manifestBytes);
    const manifestPath = objectPrefix + "/manifest.json";
    const { error: manifestUploadError } = await backupStorage.upload(manifestPath, manifestBytes, {
      contentType: "application/json",
      upsert: false,
      cacheControl: "no-store",
    });
    if (manifestUploadError) throw manifestUploadError;
    await verifyObject(backupStorage, manifestPath, manifestHash, manifestBytes.byteLength);
    totalBytes += manifestBytes.byteLength;

    const { error: completeError } = await admin.from("garden_backup_runs").update({
      status: "completed",
      completed_at: new Date().toISOString(),
      record_counts: manifest.recordCounts,
      photo_count: photos.length,
      total_bytes: totalBytes,
      data_sha256: dataHash,
      error_code: null,
    }).eq("id", run.id);
    if (completeError) throw completeError;
    try {
      await applyRetention(admin, userId, preserveRunId ? [preserveRunId] : []);
    } catch (retentionError) {
      // A retention cleanup failure must never invalidate a verified new snapshot.
      console.error("Garden backup retention cleanup failed. Error code:", safeErrorCode(retentionError));
    }
    return "completed";
  } catch (error) {
    try { await removePrefix(admin, objectPrefix); } catch (cleanupError) {
      console.error("Garden backup cleanup failed. Error code:", safeErrorCode(cleanupError));
    }
    await admin.from("garden_backup_runs").update({
      status: "failed",
      completed_at: new Date().toISOString(),
      error_code: safeErrorCode(error),
    }).eq("id", run.id);
    console.error("Garden backup failed. Error code:", safeErrorCode(error));
    return "failed";
  }
}

async function runAllBackups(admin: any): Promise<Response> {
  let completed = 0;
  let skipped = 0;
  let failed = 0;
  let page = 1;
  let exhausted = false;
  while (page <= MAX_AUTH_USER_PAGES) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) return jsonNoStore({ error: "Could not list backup accounts" }, 500);
    const users = data.users || [];
    for (const user of users) {
      try {
        const result = await createUserBackup(admin, user);
        if (result === "completed") completed += 1;
        else if (result === "skipped") skipped += 1;
        else failed += 1;
      } catch (error) {
        failed += 1;
        console.error("Garden backup account processing failed. Error code:", safeErrorCode(error));
      }
    }
    if (users.length < 200) {
      exhausted = true;
      break;
    }
    page += 1;
  }
  if (!exhausted) return jsonNoStore({ error: "Account directory exceeded the backup safety limit", completed, skipped, failed }, 503);
  if (failed) return jsonNoStore({ error: "One or more garden backups failed", completed, skipped, failed }, 500);
  return jsonNoStore({ completed, skipped, failed });
}

Deno.serve(async (req: Request) => {
  if (req.headers.has("Origin")) return jsonNoStore({ error: "Forbidden" }, 403);
  if (req.method !== "POST") return jsonNoStore({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const cronSecret = Deno.env.get("FLORA_CRON_SECRET") || "";
  if (!url || !serviceKey || !cronSecret || cronSecret.length < 32) {
    return jsonNoStore({ error: "Server configuration is incomplete" }, 503);
  }
  if (!(await isCronBearerAuthorized(req, cronSecret))) {
    return jsonNoStore({ error: "Unauthorized" }, 401);
  }
  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const bodyResult = await readLimitedRequestBody(req, MAX_BODY_BYTES);
  if (bodyResult.error) return jsonNoStore({ error: bodyResult.error }, bodyResult.status);
  let payload: any = {};
  if (bodyResult.rawBody) {
    try { payload = JSON.parse(bodyResult.rawBody); }
    catch { return jsonNoStore({ error: "Invalid backup request" }, 400); }
  }
  const action = payload?.action || "run";
  if (action === "snapshot") {
    const userId = typeof payload?.user_id === "string" ? payload.user_id : "";
    const preserveRunId = typeof payload?.preserve_snapshot_id === "string" ? payload.preserve_snapshot_id : "";
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidPattern.test(userId) || !uuidPattern.test(preserveRunId)) {
      return jsonNoStore({ error: "Invalid safety snapshot request" }, 400);
    }
    const { data: selected, error: selectedError } = await supabase.from("garden_backup_runs")
      .select("id").eq("id", preserveRunId).eq("user_id", userId).eq("status", "completed").maybeSingle();
    if (selectedError || !selected) return jsonNoStore({ error: "Selected snapshot is unavailable" }, 404);
    const { data: account, error: accountError } = await supabase.auth.admin.getUserById(userId);
    if (accountError || !account?.user) return jsonNoStore({ error: "Backup account is unavailable" }, 404);
    const result = await createUserBackup(supabase, account.user, preserveRunId);
    if (result !== "completed") return jsonNoStore({ error: "Safety snapshot could not be completed" }, 503);
    return jsonNoStore({ status: "completed" });
  }
  if (action !== "run") return jsonNoStore({ error: "Unsupported backup action" }, 400);
  return await runAllBackups(supabase);
});
