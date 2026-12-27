import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readLimitedRequestBody } from "../_shared/request-body.js";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const allowedOrigin = "https://gronote.pages.dev";
const PHOTO_BUCKET = "journal-photos";
const BACKUP_BUCKET = "garden-backups";
const MAX_BODY_BYTES = 4096;
const SAFETY_SNAPSHOT_TIMEOUT_MS = 120_000;
const EXPECTED_SUPABASE_ORIGIN = "https://symklyxbcztdsmktvhgj.supabase.co";
const MAX_DATA_BYTES = 50 * 1024 * 1024;
const MAX_PHOTOS = 500;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_PHOTO_BYTES = 200 * 1024 * 1024;
const cors = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
  "Pragma": "no-cache",
  "Vary": "Origin",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function safeErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String((error as { code?: unknown }).code || "");
    return /^[A-Z0-9_]{1,32}$/.test(code) ? code : "unknown";
  }
  return error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name) ? error.name : "unknown";
}

function decodeTokenClaims(token: string): Record<string, unknown> | null {
  try {
    const segment = token.split(".")[1];
    if (!segment) return null;
    const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")));
  } catch {
    return null;
  }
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

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
}

function referencedPhotoPaths(data: any, userId: string): string[] {
  const paths = new Set<string>();
  for (const plant of data.plants) {
    if (plant.custom_icon_path) paths.add(safePhotoPath(plant.custom_icon_path, userId));
  }
  for (const log of data.plant_logs) {
    if (!Array.isArray(log.photos)) throw new Error("invalid_photo_collection");
    for (const photo of log.photos) {
      if (typeof photo === "string" && photo.trim()) paths.add(safePhotoPath(photo, userId));
    }
  }
  if (paths.size > MAX_PHOTOS) throw new Error("photo_count_limit");
  return [...paths].sort();
}

async function removeStagedPhotos(admin: any, paths: string[]): Promise<void> {
  const storage = admin.storage.from(PHOTO_BUCKET);
  for (let offset = 0; offset < paths.length; offset += 100) {
    const { error } = await storage.remove(paths.slice(offset, offset + 100));
    if (error) throw error;
  }
}

Deno.serve(async (req: Request) => {
  const requestOrigin = req.headers.get("origin");
  if (requestOrigin && requestOrigin !== allowedOrigin) return reply({ error: "Origin not allowed" }, 403);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const cronSecret = Deno.env.get("FLORA_CRON_SECRET") || "";
  if (!supabaseUrl || !anonKey || !serviceKey || cronSecret.length < 32) {
    return reply({ error: "Garden restore is temporarily unavailable" }, 503);
  }

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.trim().toLowerCase().startsWith("bearer ")
    ? authHeader.trim().slice(7).trim()
    : "";
  if (!token) return reply({ error: "Please sign in again before restoring a snapshot" }, 401);

  let supabaseOrigin = "";
  try { supabaseOrigin = new URL(supabaseUrl).origin; } catch { return reply({ error: "Garden restore is temporarily unavailable" }, 503); }
  if (supabaseOrigin !== EXPECTED_SUPABASE_ORIGIN) return reply({ error: "Garden restore is temporarily unavailable" }, 503);

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user) return reply({ error: "Your session is no longer valid. Please sign in again." }, 401);

  const claims = decodeTokenClaims(token);
  const sessionId = typeof claims?.session_id === "string" ? claims.session_id : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
    return reply({ error: "Your session has expired. Please sign in again." }, 401);
  }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: mfaRequired, error: mfaError } = await admin.rpc("gronote_user_has_verified_mfa", { p_user_id: user.id });
  if (mfaError) return reply({ error: "Garden restore security checks are temporarily unavailable" }, 503);
  if (mfaRequired === true && claims?.aal !== "aal2") {
    return reply({ error: "Complete authenticator verification before restoring a garden snapshot" }, 403);
  }
  const { data: activeSession, error: sessionError } = await admin.rpc("gronote_admin_session_is_active", {
    p_user_id: user.id,
    p_session_id: sessionId,
  });
  if (sessionError) {
    console.error("Garden restore session check failed. Error code:", safeErrorCode(sessionError));
    return reply({ error: "Garden restore security checks are temporarily unavailable" }, 503);
  }
  if (activeSession !== true) return reply({ error: "Your session has expired. Please sign in again." }, 401);

  const bodyResult = await readLimitedRequestBody(req, MAX_BODY_BYTES);
  if (bodyResult.error) return reply({ error: bodyResult.error }, bodyResult.status);
  let body: any;
  try { body = JSON.parse(bodyResult.rawBody); }
  catch { return reply({ error: "Invalid restore request" }, 400); }
  const snapshotRunId = typeof body?.snapshot_id === "string" ? body.snapshot_id : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(snapshotRunId)) {
    return reply({ error: "Choose a valid cloud snapshot" }, 400);
  }

  const trustedIp = req.headers.get("cf-connecting-ip")?.trim();
  const ip = trustedIp && trustedIp.length <= 64 ? trustedIp : "unknown";
  const [ipLimit, userLimit] = await Promise.all([
    admin.rpc("consume_edge_rate_limit", { p_key: "garden-restore-ip:" + ip, p_max_attempts: 20, p_window_seconds: 900 }),
    admin.rpc("consume_edge_rate_limit", { p_key: "garden-restore-user:" + user.id, p_max_attempts: 3, p_window_seconds: 3600 }),
  ]);
  if (ipLimit.error || userLimit.error) return reply({ error: "Garden restore is temporarily unavailable" }, 503);
  if (ipLimit.data !== true || userLimit.data !== true) {
    return reply({ error: "Too many restore attempts. Please wait before trying again." }, 429);
  }

  const { data: run, error: runError } = await admin.from("garden_backup_runs")
    .select("id,user_id,snapshot_id,created_at,completed_at,status,object_prefix,record_counts,photo_count,total_bytes,data_sha256")
    .eq("id", snapshotRunId).eq("user_id", user.id).eq("status", "completed").maybeSingle();
  if (runError || !run) return reply({ error: "That cloud snapshot is no longer available" }, 404);
  const objectPrefixParts = typeof run.object_prefix === "string" ? run.object_prefix.split("/") : [];
  if (typeof run.snapshot_id !== "string" || objectPrefixParts.length !== 3 ||
      objectPrefixParts[0] !== user.id || !/^\d{4}-\d{2}-\d{2}$/.test(objectPrefixParts[1]) ||
      objectPrefixParts[2] !== run.snapshot_id ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(run.snapshot_id)) {
    return reply({ error: "The selected snapshot could not be verified" }, 409);
  }

  const backupStorage = admin.storage.from(BACKUP_BUCKET);
  const photoStorage = admin.storage.from(PHOTO_BUCKET);
  const prefix = run.object_prefix;
  const { data: manifestFile, error: manifestError } = await backupStorage.download(prefix + "/manifest.json");
  if (manifestError || !manifestFile) return reply({ error: "The selected snapshot is incomplete" }, 409);
  const manifestBytes = new Uint8Array(await manifestFile.arrayBuffer());
  if (manifestBytes.byteLength > 2 * 1024 * 1024) return reply({ error: "The selected snapshot manifest is invalid" }, 409);
  let manifest: any;
  try { manifest = JSON.parse(new TextDecoder().decode(manifestBytes)); }
  catch { return reply({ error: "The selected snapshot manifest is invalid" }, 409); }

  if (manifest?.format !== "GROnote Automatic Garden Backup" || manifest?.formatVersion !== 1 ||
      manifest?.accountId !== user.id || manifest?.snapshotId !== run.snapshot_id ||
      manifest?.data?.path !== prefix + "/garden-data.json" ||
      !Array.isArray(manifest.photos) || manifest.photos.length > MAX_PHOTOS ||
      Number(manifest.recordCounts?.photos) !== manifest.photos.length ||
      Number(run.photo_count) !== manifest.photos.length) {
    return reply({ error: "The selected snapshot failed its integrity checks" }, 409);
  }

  const { data: dataFile, error: dataError } = await backupStorage.download(prefix + "/garden-data.json");
  if (dataError || !dataFile) return reply({ error: "The selected snapshot data is unavailable" }, 409);
  const dataBytes = new Uint8Array(await dataFile.arrayBuffer());
  if (!dataBytes.byteLength || dataBytes.byteLength > MAX_DATA_BYTES ||
      Number(manifest.data.size) !== dataBytes.byteLength ||
      typeof run.data_sha256 !== "string" ||
      manifest.data.sha256 !== run.data_sha256 ||
      await sha256(dataBytes) !== run.data_sha256) {
    return reply({ error: "The selected snapshot failed its data integrity check" }, 409);
  }

  let snapshotData: any;
  try { snapshotData = JSON.parse(new TextDecoder().decode(dataBytes)); }
  catch { return reply({ error: "The selected snapshot data is invalid" }, 409); }
  const collections = ["plants", "plant_logs", "user_plant_locations", "feed_reminders", "personal_plant_library"];
  if (snapshotData?.format !== "GROnote Garden Backup Data" || snapshotData?.formatVersion !== 1 ||
      collections.some(key => !Array.isArray(snapshotData[key])) ||
      collections.some(key => snapshotData[key].length > (key === "user_plant_locations" ? 1 : key === "personal_plant_library" ? 5000 : 50000))) {
    return reply({ error: "The selected snapshot data is not supported" }, 409);
  }
  for (const key of ["plants", "plant_logs", "user_plant_locations", "feed_reminders"]) {
    if (snapshotData[key].some((row: any) => row?.user_id !== user.id)) {
      return reply({ error: "The selected snapshot failed its account ownership check" }, 409);
    }
  }
  for (const key of ["plants", "plant_logs", "user_plant_locations", "feed_reminders"]) {
    if (Number(manifest.recordCounts?.[key]) !== snapshotData[key].length ||
        Number(run.record_counts?.[key]) !== snapshotData[key].length) {
      return reply({ error: "The selected snapshot record counts do not match" }, 409);
    }
  }

  let referencedPaths: string[];
  try { referencedPaths = referencedPhotoPaths(snapshotData, user.id); }
  catch (error) {
    console.error("Garden restore photo reference check failed. Error code:", safeErrorCode(error));
    return reply({ error: "The selected snapshot contains an invalid photo reference" }, 409);
  }
  const manifestPaths = new Set<string>();
  let manifestPhotoBytes = 0;
  for (const photo of manifest.photos) {
    let sourcePath: string;
    try { sourcePath = safePhotoPath(photo?.sourcePath, user.id); }
    catch { return reply({ error: "The selected snapshot contains an invalid photo path" }, 409); }
    const expectedBackupPath = prefix + "/photos/" + sourcePath.split("/").map(part => encodeURIComponent(part)).join("/");
    if (photo.backupPath !== expectedBackupPath || manifestPaths.has(sourcePath) ||
        !Number.isInteger(photo.size) || photo.size < 1 || photo.size > MAX_PHOTO_BYTES ||
        typeof photo.sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(photo.sha256)) {
      return reply({ error: "The selected snapshot photo manifest is invalid" }, 409);
    }
    manifestPaths.add(sourcePath);
    manifestPhotoBytes += photo.size;
    if (manifestPhotoBytes > MAX_TOTAL_PHOTO_BYTES) return reply({ error: "The selected snapshot exceeds the photo restore limit" }, 409);
  }
  if (referencedPaths.length !== manifestPaths.size || referencedPaths.some(path => !manifestPaths.has(path))) {
    return reply({ error: "The selected snapshot photo references do not match its manifest" }, 409);
  }

  // Make a verified safety snapshot of the current live garden before changing anything.
  // The backup handler preserves the selected older snapshot during its retention pass.
  const safetyResponse = await fetch(`${supabaseUrl}/functions/v1/garden-backup`, {
    method: "POST",
    redirect: "error",
    headers: {
      "Authorization": "Bearer " + cronSecret,
      "apikey": anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action: "snapshot", user_id: user.id, preserve_snapshot_id: run.id }),
    signal: AbortSignal.timeout(SAFETY_SNAPSHOT_TIMEOUT_MS),
  });
  if (!safetyResponse.ok) {
    console.error("Garden restore safety snapshot failed.");
    return reply({ error: "GROnote could not create a safety snapshot of your current garden, so nothing was restored. Please try again later." }, 503);
  }
  const safetyResult = await safetyResponse.json().catch(() => null);
  if (safetyResult?.status !== "completed") {
    return reply({ error: "GROnote could not verify a safety snapshot of your current garden, so nothing was restored." }, 503);
  }

  const restoreId = crypto.randomUUID();
  const stagedPaths: string[] = [];
  let previousMetadata: Record<string, unknown> | null = null;
  let metadataChanged = false;
  try {
    const pathMap = new Map<string, string>();
    for (const photo of manifest.photos) {
      const sourcePath = photo.sourcePath as string;
      const targetPath = user.id + "/restore/" + restoreId + "/" + sourcePath.slice(user.id.length + 1);
      const { data: photoFile, error: photoDownloadError } = await backupStorage.download(photo.backupPath);
      if (photoDownloadError || !photoFile) throw new Error("backup_photo_download_failed");
      const bytes = new Uint8Array(await photoFile.arrayBuffer());
      if (bytes.byteLength !== photo.size || await sha256(bytes) !== photo.sha256) throw new Error("backup_photo_integrity_failed");
      const { error: photoUploadError } = await photoStorage.upload(targetPath, bytes, {
        contentType: "image/jpeg",
        upsert: false,
        cacheControl: "3600",
      });
      if (photoUploadError) throw photoUploadError;
      stagedPaths.push(targetPath);
      pathMap.set(sourcePath, targetPath);
    }

    for (const plant of snapshotData.plants) {
      if (plant.custom_icon_path) {
        const mapped = pathMap.get(plant.custom_icon_path);
        if (!mapped) throw new Error("plant_photo_mapping_failed");
        plant.custom_icon_path = mapped;
      }
    }
    for (const log of snapshotData.plant_logs) {
      log.photos = log.photos.map((path: unknown) => {
        if (typeof path !== "string" || !path.trim()) return path;
        const mapped = pathMap.get(path);
        if (!mapped) throw new Error("journal_photo_mapping_failed");
        return mapped;
      });
    }

    const { data: currentUserResult, error: currentUserError } = await admin.auth.admin.getUserById(user.id);
    if (currentUserError || !currentUserResult?.user) throw new Error("restore_user_lookup_failed");
    previousMetadata = currentUserResult.user.user_metadata && typeof currentUserResult.user.user_metadata === "object"
      ? currentUserResult.user.user_metadata
      : {};
    const nextMetadata = { ...previousMetadata, personal_plant_library: snapshotData.personal_plant_library };
    const { error: metadataError } = await admin.auth.admin.updateUserById(user.id, { user_metadata: nextMetadata });
    if (metadataError) throw metadataError;
    metadataChanged = true;

    const { error: restoreError } = await admin.rpc("restore_garden_snapshot_data", {
      p_user_id: user.id,
      p_data: snapshotData,
    });
    if (restoreError) throw restoreError;

    return reply({
      status: "completed",
      restored: true,
      safetySnapshotCreated: true,
      recordCounts: {
        plants: snapshotData.plants.length,
        plant_logs: snapshotData.plant_logs.length,
        user_plant_locations: snapshotData.user_plant_locations.length,
        feed_reminders: snapshotData.feed_reminders.length,
        photos: stagedPaths.length,
      },
    });
  } catch (error) {
    if (metadataChanged && previousMetadata) {
      const { error: rollbackMetadataError } = await admin.auth.admin.updateUserById(user.id, { user_metadata: previousMetadata });
      if (rollbackMetadataError) {
        console.error("Garden restore metadata rollback failed. Error code:", safeErrorCode(rollbackMetadataError));
      }
    }
    try { await removeStagedPhotos(admin, stagedPaths); }
    catch (cleanupError) {
      console.error("Garden restore staged photo cleanup failed. Error code:", safeErrorCode(cleanupError));
    }
    console.error("Garden restore failed. Error code:", safeErrorCode(error));
    return reply({ error: "GROnote could not complete the restore. Your existing garden data was not replaced; your safety snapshot is available in the backup list." }, 500);
  }
});
