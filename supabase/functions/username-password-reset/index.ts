import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readLimitedRequestBody } from "../_shared/request-body.js";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const allowedOrigins = new Set(["https://gronote.pages.dev"]);
const corsHeaders = (origin: string | null) => ({
  ...(origin && allowedOrigins.has(origin) ? { "Access-Control-Allow-Origin": origin, "Vary": "Origin" } : {}),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  "Pragma": "no-cache",
});
const reply = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  const requestOrigin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(requestOrigin) });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405, requestOrigin);
  if (!requestOrigin || !allowedOrigins.has(requestOrigin)) return reply({ error: "Origin not allowed" }, 403, requestOrigin);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) {
    console.error("Password reset configuration is missing required Supabase environment variables.");
    return reply({ error: "Password reset service is temporarily unavailable. Please try again later." }, 503, requestOrigin);
  }

  try {
    const bodyResult = await readLimitedRequestBody(req, 8192);
    if (bodyResult.error) return reply({ error: bodyResult.error }, bodyResult.status, requestOrigin);
    const rawBody = bodyResult.rawBody;
    let body: any;
    try { body = JSON.parse(rawBody); }
    catch { return reply({ error: "Invalid request" }, 400); }
    const usernameKey = typeof body?.username === "string"
      ? body.username.trim().replace(/^@/, "").toLowerCase()
      : "";
    if (!/^[a-z0-9._-]{3,24}$/.test(usernameKey)) {
      return reply({ error: "Enter a valid username" }, 400, requestOrigin);
    }
    const requestedRedirect = String(body?.redirectTo || "");
    if (!usernameKey || usernameKey.length > 80) return reply({ error: "Enter a valid username" }, 400, requestOrigin);
    if (!requestedRedirect) return reply({ error: "The password reset return address is missing" }, 400, requestOrigin);

    let redirectTo: string;
    try {
      const target = new URL(requestedRedirect);
      if (target.origin !== requestOrigin || target.searchParams.get("password-recovery") !== "1") {
        return reply({ error: "Invalid password reset return address" }, 400, requestOrigin);
      }
      redirectTo = target.toString();
    } catch {
      return reply({ error: "Invalid password reset return address" }, 400, requestOrigin);
    }

    const admin = createClient(url, service, { auth: { autoRefreshToken: false, persistSession: false } });
    const trustedIp = req.headers.get("cf-connecting-ip")?.trim();
    // Only use the IP injected by Supabase's Cloudflare edge. Forwarded-IP headers
    // can be supplied by direct callers and must not control rate-limit buckets.
    const ip = trustedIp && trustedIp.length <= 64 ? trustedIp : "unknown";
    const ipLimit = await admin.rpc("consume_edge_rate_limit", {
      p_key: "password-reset-ip:" + ip, p_max_attempts: 10, p_window_seconds: 3600
    });
    if (ipLimit.error) throw new Error("Password reset service is temporarily unavailable.");
    // Stop here when the IP is over limit so arbitrary usernames cannot create
    // additional rate-limit buckets for a caller that is already blocked.
    if (ipLimit.data !== true) return reply({ requested: true }, 200, requestOrigin);
    const usernameLimit = await admin.rpc("consume_edge_rate_limit", {
      p_key: "password-reset-user:" + usernameKey, p_max_attempts: 3, p_window_seconds: 3600
    });
    if (usernameLimit.error) throw new Error("Password reset service is temporarily unavailable.");
    if (usernameLimit.data !== true) return reply({ requested: true }, 200, requestOrigin);
    const { data: usernameRow, error: lookupError } = await admin
      .from("gronote_usernames")
      .select("user_id")
      .eq("username_key", usernameKey)
      .maybeSingle();
    if (lookupError) throw lookupError;

    // Perform the same Auth user lookup and password-reset request whether or
    // not the username exists. A reserved .invalid address cannot receive mail,
    // but avoids skipping the provider request for unknown usernames.
    const isKnownUsername = Boolean(usernameRow?.user_id);
    const resetLookupUserId = usernameRow?.user_id || "00000000-0000-4000-8000-000000000001";
    const { data: userData, error: userError } = await admin.auth.admin.getUserById(resetLookupUserId);
    const email = !userError && typeof userData?.user?.email === "string"
      ? userData.user.email
      : "";
    const resetEmail = email || "gronote-password-reset@invalid.invalid";
    const publicClient = createClient(url, anon, { auth: { autoRefreshToken: false, persistSession: false } });
    const { error: resetError } = await publicClient.auth.resetPasswordForEmail(resetEmail, { redirectTo });
    if (resetError) throw resetError;
    if (isKnownUsername && userError) throw userError;

    // Keep the response identical whether or not the username exists.
    return reply({ requested: true }, 200, requestOrigin);
  } catch (error) {
    // Keep provider/database details in server logs only. Returning raw Auth or
    // Postgres messages can disclose implementation details to unauthenticated callers.
    console.error("Username password reset request failed.");
    return reply({ error: "Password reset is temporarily unavailable. Please try again later." }, 503, requestOrigin);
  }
});
