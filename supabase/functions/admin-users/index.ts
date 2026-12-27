import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readLimitedRequestBody } from "../_shared/request-body.js";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const allowedOrigin = "https://gronote.pages.dev";
const MAX_ACCOUNT_PHOTO_OBJECTS = 10_000;
const MAX_ACCOUNT_PHOTO_FOLDERS = 10_000;
const MAX_ACCOUNT_PHOTO_FOLDER_DEPTH = 20;
const MAX_AUTH_USER_PAGES = 50;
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
  return error instanceof Error ? error.name : "unknown";
}

Deno.serve(async (req: Request) => {
  const requestOrigin = req.headers.get("origin");
  if (requestOrigin && requestOrigin !== allowedOrigin) {
    return new Response(JSON.stringify({ error: "Origin not allowed" }), {
      status: 403,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) {
    console.error("Administrator API configuration is missing required Supabase environment variables.");
    return reply({ error: "Administrator service is temporarily unavailable" }, 503);
  }

  const authHeader = req.headers.get("Authorization") || "";
  const trimmedHeader = authHeader.trim();
  const token = trimmedHeader.toLowerCase().startsWith("bearer ")
    ? trimmedHeader.slice(7).trim()
    : trimmedHeader;
  if (!token) return reply({ error: "Authentication required" }, 401);

  const caller = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: { user }, error: authError } = await caller.auth.getUser(token);
  if (authError || !user) return reply({ error: "Invalid session" }, 401);
  if (user.app_metadata?.role !== "admin") return reply({ error: "Administrator access required" }, 403);

  const admin = createClient(url, service, { auth: { autoRefreshToken: false, persistSession: false } });
  // getUser above verifies the token signature; inspect its verified AAL claim before
  // allowing a privileged service-role operation for an MFA-protected administrator.
  const tokenClaims = (() => {
    try {
      const segment = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(atob(segment));
    } catch { return null; }
  })();
  const { data: mfaRequired, error: mfaLookupError } = await admin.rpc("gronote_user_has_verified_mfa", { p_user_id: user.id });
  if (mfaLookupError) return reply({ error: "Administrator security check is temporarily unavailable" }, 503);
  if (mfaRequired === true && tokenClaims?.aal !== "aal2") {
    return reply({ error: "Complete authenticator verification before using administrator tools" }, 403);
  }

  // A valid JWT can remain cryptographically valid until exp after sign-out.
  // Require its signed session_id to still exist in Auth before any service-role action.
  const sessionId = typeof tokenClaims?.session_id === "string" ? tokenClaims.session_id : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
    return reply({ error: "Invalid session" }, 401);
  }
  const { data: activeSession, error: sessionCheckError } = await admin.rpc("gronote_admin_session_is_active", {
    p_user_id: user.id,
    p_session_id: sessionId
  });
  if (sessionCheckError) {
    console.error("Administrator active-session check failed. Error code:", safeErrorCode(sessionCheckError));
    return reply({ error: "Administrator security check is temporarily unavailable" }, 503);
  }
  if (activeSession !== true) return reply({ error: "Invalid or expired session. Please sign in again." }, 401);
  try {
    // Rate-limit all administrator operations by the trusted client IP before
    // applying the per-administrator account limit.
    const trustedIp = req.headers.get("cf-connecting-ip")?.trim();
    const ip = trustedIp && trustedIp.length <= 64 ? trustedIp : "unknown";
    const { data: ipAllowed, error: ipRateError } = await admin.rpc("consume_edge_rate_limit", {
      p_key: "admin-api-ip:" + ip,
      p_max_attempts: 120,
      p_window_seconds: 900
    });
    if (ipRateError) {
      console.error("Admin IP rate-limit check failed. Error code:", safeErrorCode(ipRateError));
      return reply({ error: "Administrator service is temporarily unavailable" }, 503);
    }
    if (ipAllowed !== true) return reply({ error: "Too many administrator requests from this network. Please wait and try again." }, 429);

    // Keep the existing account-level limit as an independent second boundary.
    const { data: allowed, error: rateError } = await admin.rpc("consume_edge_rate_limit", {
      p_key: "admin-api-user:" + user.id,
      p_max_attempts: 60,
      p_window_seconds: 900
    });
    if (rateError) {
      console.error("Admin rate-limit check failed. Error code:", safeErrorCode(rateError));
      return reply({ error: "Administrator service is temporarily unavailable" }, 503);
    }
    if (allowed !== true) return reply({ error: "Too many administrator requests. Please wait and try again." }, 429);

    const bodyResult = await readLimitedRequestBody(req, 16384);
    if (bodyResult.error) return reply({ error: bodyResult.error }, bodyResult.status);
    const rawBody = bodyResult.rawBody;
    let body: any;
    try { body = JSON.parse(rawBody); }
    catch { return reply({ error: "Invalid request" }, 400); }
    const action = body?.action;

    async function deleteAccountById(targetId: string) {
      if (!targetId || targetId === user.id) {
        return reply({ error: "You cannot delete your own administrator account" }, 400);
      }
      const { data: target, error: getError } = await admin.auth.admin.getUserById(targetId);
      if (getError || !target?.user) return reply({ error: "User not found" }, 404);
      if (target.user.app_metadata?.role === "admin") {
        return reply({ error: "Administrator accounts cannot be deleted here" }, 403);
      }

      // Remove account-owned files using the Storage API (storage.objects is not a public table).
      let removedPhotos = 0;
      for (const bucket of ["journal-photos", "FloraScan", "garden-backups"]) {
        const storage = admin.storage.from(bucket);
        const paths: string[] = [];
        let visitedFolders = 0;
        const walkFolder = async (prefix: string, depth = 0): Promise<void> => {
          if (depth > MAX_ACCOUNT_PHOTO_FOLDER_DEPTH) {
            throw new Error("Account photo cleanup exceeds the supported folder depth in " + bucket);
          }
          visitedFolders += 1;
          if (visitedFolders > MAX_ACCOUNT_PHOTO_FOLDERS) {
            throw new Error("Account photo cleanup exceeds the supported folder count in " + bucket);
          }
          let offset = 0;
          const pageSize = 100;
          while (true) {
            const { data: entries, error: listError } = await storage.list(prefix, {
              limit: pageSize,
              offset,
              sortBy: { column: "name", order: "asc" }
            });
            if (listError) throw new Error("Could not list account photos in " + bucket + ": " + listError.message);
            if (!entries || entries.length === 0) break;
            for (const entry of entries) {
              const entryPath = prefix ? prefix + "/" + entry.name : entry.name;
              if (entry.id === null) {
                await walkFolder(entryPath, depth + 1);
              } else {
                if (paths.length >= MAX_ACCOUNT_PHOTO_OBJECTS) {
                  throw new Error("Account photo cleanup exceeds the supported object limit in " + bucket);
                }
                paths.push(entryPath);
              }
            }
            if (entries.length < pageSize) break;
            offset += entries.length;
          }
        };
        await walkFolder(targetId);
        for (let i = 0; i < paths.length; i += 100) {
          const batch = paths.slice(i, i + 100);
          const { error: storageError } = await storage.remove(batch);
          if (storageError) throw new Error("Could not remove account photos from " + bucket + ": " + storageError.message);
          removedPhotos += batch.length;
        }
      }

      // Delete the account's rows explicitly, in dependency-safe order.
      for (const table of ["garden_backup_runs", "feed_reminders", "plant_logs", "plants", "user_plant_locations", "gronote_usernames"]) {
        const { error: deleteError } = await admin.from(table).delete().eq("user_id", targetId);
        if (deleteError) throw new Error("Could not remove account data from " + table + ": " + deleteError.message);
      }

      // Auth deletion is last so the account remains recoverable if data cleanup fails.
      const { error: authDeleteError } = await admin.auth.admin.deleteUser(targetId);
      if (authDeleteError) throw authDeleteError;
      return reply({ deleted: true, removed_photos: removedPhotos });
    }

    if (action === "delete-user") {
      return await deleteAccountById(String(body.user_id || ""));
    }

    if (action === "delete-email") {
      const email = String(body.email || "").trim().toLowerCase();
      if (!email || !email.includes("@")) return reply({ error: "A valid email address is required" }, 400);
      let page = 1;
      let usersExhausted = false;
      while (page <= MAX_AUTH_USER_PAGES) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
        if (error) throw error;
        const match = data.users.find((candidate: { email?: string }) => String(candidate.email || "").toLowerCase() === email);
        if (match) return await deleteAccountById(match.id);
        if (data.users.length < 200) {
          usersExhausted = true;
          break;
        }
        page += 1;
      }
      if (!usersExhausted) {
        return reply({ error: "Account directory exceeds the supported search limit. Please contact support." }, 503);
      }
      return reply({ deleted: false, message: "No matching account was found." });
    }

    if (action === "list") {
      const allUsers = [];
      let page = 1;
      let usersExhausted = false;
      while (page <= MAX_AUTH_USER_PAGES) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
        if (error) throw error;
        allUsers.push(...data.users);
        if (data.users.length < 200) {
          usersExhausted = true;
          break;
        }
        page += 1;
      }
      if (!usersExhausted) {
        return reply({ error: "Account directory exceeds the supported listing limit. Please narrow the request or contact support." }, 503);
      }
      return reply({ users: allUsers.map(u => ({
        id: u.id,
        email: u.email,
        username: u.user_metadata?.username || "",
        created_at: u.created_at,
        last_sign_in_at: u.last_sign_in_at,
        email_confirmed_at: u.email_confirmed_at,
        registration_pending: !u.email_confirmed_at || !String(u.user_metadata?.username || "").trim(),
        disabled: !!u.banned_until && new Date(u.banned_until) > new Date(),
        role: u.app_metadata?.role === "admin" ? "admin" : "user"
      })) });
    }

    if (action === "invite") {
      const email = String(body.email || "").trim().toLowerCase();
      const name = String(body.name || "").trim().split(" ").filter(Boolean).join(" ");
      if (!name || name.length > 80) return reply({ error: "Enter the gardener's name (up to 80 characters)" }, 400);
      const at = email.indexOf("@");
      if (at < 1 || at !== email.lastIndexOf("@") || email.indexOf(".", at) < at + 2 || email.endsWith(".")) {
        return reply({ error: "Enter a valid email address" }, 400);
      }
      const requestOrigin = req.headers.get("origin");
      const requestedRedirect = String(body.redirectTo || "");
      if (!requestOrigin || !requestedRedirect) return reply({ error: "The app invitation return address is missing" }, 400);
      let redirectTo: string;
      try {
        const appOrigin = new URL(requestOrigin).origin;
        const target = new URL(requestedRedirect);
        if (target.origin !== appOrigin || target.searchParams.get("invite") !== "1") {
          return reply({ error: "Invalid invitation return address" }, 400);
        }
        redirectTo = target.toString();
      } catch {
        return reply({ error: "Invalid invitation return address" }, 400);
      }
      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
        redirectTo,
        data: { name, full_name: name }
      });
      if (error) throw error;
      return reply({ invited: true, user: { id: data.user.id, email: data.user.email } });
    }

    if (action === "disable" || action === "enable") {
      const id = String(body.user_id || "");
      if (!id || id === user.id) return reply({ error: "You cannot change your own account status" }, 400);
      const { data: target, error: getError } = await admin.auth.admin.getUserById(id);
      if (getError || !target.user) return reply({ error: "User not found" }, 404);
      if (target.user.app_metadata?.role === "admin") return reply({ error: "Administrator accounts cannot be disabled here" }, 403);
      const { error } = await admin.auth.admin.updateUserById(id, {
        ban_duration: action === "disable" ? "876000h" : "none"
      });
      if (error) throw error;
      return reply({ updated: true });
    }

    return reply({ error: "Unknown action" }, 400);
  } catch (error) {
    // Keep provider, database, and storage details in server logs only.
    console.error("Administrator operation failed. Error code/type:", safeErrorCode(error));
    return reply({ error: "The administrator request could not be completed. Please try again later." }, 500);
  }
});
