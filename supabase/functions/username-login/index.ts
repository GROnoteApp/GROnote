import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
import { readJsonResponseLimited } from "../_shared/upstream-json.js";

const AUTH_FETCH_TIMEOUT_MS = 10_000;
const allowedOrigin = "https://gronote.pages.dev";

function safeErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String((error as { code?: unknown }).code || "");
    return /^[A-Z0-9_]{1,32}$/.test(code) ? code : "unknown";
  }
  return error instanceof Error ? error.name : "unknown";
}
const corsHeadersFor = (origin: string | null) => ({
  ...(origin === allowedOrigin ? { "Access-Control-Allow-Origin": allowedOrigin, "Vary": "Origin" } : {}),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  "Pragma": "no-cache",
});
async function readLimitedRequestBody(req: Request, maxBytes: number): Promise<{ rawBody: string; error?: never; status?: never } | { rawBody?: never; error: string; status: number }> {
  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader && !/^\d+$/.test(contentLengthHeader)) {
    return { error: "Invalid request length", status: 400 };
  }
  if (contentLengthHeader && Number(contentLengthHeader) > maxBytes) {
    return { error: "Request is too large", status: 413 };
  }
  const requestReader = req.body?.getReader();
  if (!requestReader) return { rawBody: "" };
  const requestChunks: Uint8Array[] = [];
  let requestBytes = 0;
  while (true) {
    const { done, value } = await requestReader.read();
    if (done) break;
    requestBytes += value.byteLength;
    if (requestBytes > maxBytes) {
      await requestReader.cancel();
      return { error: "Request is too large", status: 413 };
    }
    requestChunks.push(value);
  }
  const requestBody = new Uint8Array(requestBytes);
  let requestOffset = 0;
  for (const chunk of requestChunks) {
    requestBody.set(chunk, requestOffset);
    requestOffset += chunk.byteLength;
  }
  try {
    return { rawBody: new TextDecoder("utf-8", { fatal: true }).decode(requestBody) };
  } catch {
    return { error: "Invalid request encoding", status: 400 };
  }
}

Deno.serve(async (req: Request) => {
  const requestOrigin = req.headers.get("origin");
  const corsHeaders = corsHeadersFor(requestOrigin);
  if (requestOrigin && requestOrigin !== allowedOrigin) return Response.json({ error: "Origin not allowed" }, { status: 403, headers: corsHeaders });
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });
  try {
    const bodyResult = await readLimitedRequestBody(req, 8192);
    if (bodyResult.error) return Response.json({ error: bodyResult.error }, { status: bodyResult.status, headers: corsHeaders });
    const rawBody = bodyResult.rawBody;
    let body: any;
    try { body = JSON.parse(rawBody); }
    catch { return Response.json({ error: "Invalid request" }, { status: 400, headers: corsHeaders }); }
    const normalizedUsername = typeof body?.username === "string" ? body.username.trim().replace(/^@/, "").toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (!/^[a-z0-9._-]{3,24}$/.test(normalizedUsername) || !password || password.length > 1024) {
      return Response.json({ error: "Invalid username or password." }, { status: 400, headers: corsHeaders });
    }
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey) {
      console.error("Username login configuration is missing required Supabase environment variables.");
      return Response.json({ error: "Sign-in is temporarily unavailable." }, { status: 503, headers: corsHeaders });
    }
    // Apply independent IP and username limits before doing any account lookup.
    const trustedIp = req.headers.get("cf-connecting-ip")?.trim();
    // Only use the IP injected by Supabase's Cloudflare edge. Forwarded-IP headers
    // can be supplied by direct callers and must not control rate-limit buckets.
    const ip = trustedIp && trustedIp.length <= 64 ? trustedIp : "unknown";
    const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const ipLimit = await admin.rpc("consume_edge_rate_limit", {
      p_key: "login-ip:" + ip, p_max_attempts: 30, p_window_seconds: 900
    });
    if (ipLimit.error) {
      console.error("Login IP rate-limit check failed. Error code:", safeErrorCode(ipLimit.error));
      return Response.json({ error: "Sign-in is temporarily unavailable." }, { status: 503, headers: corsHeaders });
    }
    // Stop here when the IP is over limit. Do not create a new username bucket
    // for every arbitrary username sent by a blocked caller.
    if (ipLimit.data !== true) {
      return Response.json({ error: "Too many sign-in attempts. Please wait and try again." }, { status: 429, headers: corsHeaders });
    }
    const usernameLimit = await admin.rpc("consume_edge_rate_limit", {
      p_key: "login-user:" + normalizedUsername, p_max_attempts: 8, p_window_seconds: 900
    });
    if (usernameLimit.error) {
      console.error("Login username rate-limit check failed. Error code:", safeErrorCode(usernameLimit.error));
      return Response.json({ error: "Sign-in is temporarily unavailable." }, { status: 503, headers: corsHeaders });
    }
    if (usernameLimit.data !== true) {
      return Response.json({ error: "Too many sign-in attempts. Please wait and try again." }, { status: 429, headers: corsHeaders });
    }

    // Resolve only the requested username through the private username index.
    // Never enumerate or return the Auth user directory.
    const { data: usernameRow, error: lookupError } = await admin.from("gronote_usernames")
      .select("user_id").eq("username_key", normalizedUsername).maybeSingle();
    if (lookupError) {
      console.error("Username lookup failed. Error code:", safeErrorCode(lookupError));
      return Response.json({ error: "Sign-in is temporarily unavailable." }, { status: 503, headers: corsHeaders });
    }
    // Always perform the password-grant request, even when the username is unknown.
    // This avoids an obvious early-return timing difference that could help enumerate accounts.
    // The reserved .invalid domain cannot belong to a real GROnote account.
    let email = "gronote-login@invalid.invalid";
    if (usernameRow?.user_id) {
      const { data: userData, error: userError } = await admin.auth.admin.getUserById(usernameRow.user_id);
      if (!userError && userData?.user?.email) email = userData.user.email;
    }
    // Supabase Auth remains responsible for password verification and its configured rate limits.
    const authResponse = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: "POST",
      redirect: "error",
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(AUTH_FETCH_TIMEOUT_MS),
      body: JSON.stringify({ email, password }),
    });
    const authData = await readJsonResponseLimited(authResponse, 262_144);
    if (!authResponse.ok || !authData.access_token || !authData.refresh_token) {
      return Response.json({ error: "Invalid username or password." }, { status: 401, headers: corsHeaders });
    }
    return Response.json({
      access_token: authData.access_token, refresh_token: authData.refresh_token,
      token_type: authData.token_type, expires_in: authData.expires_in,
      expires_at: authData.expires_at, user: authData.user,
    }, { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    console.error("Username sign-in failed. Error code/type:", safeErrorCode(error));
    return Response.json({ error: "Invalid username or password." }, { status: 401, headers: corsHeaders });
  }
});