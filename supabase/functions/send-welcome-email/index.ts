import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJsonResponseLimited } from "../_shared/upstream-json.js";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const RESEND_FETCH_TIMEOUT_MS = 15_000;
const SUPABASE_AUTH_FETCH_TIMEOUT_MS = 10_000;
const allowedOrigin = "https://gronote.pages.dev";
const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  "Pragma": "no-cache",
  "Vary": "Origin",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] || character);
}

function safeErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String((error as { code?: unknown }).code || "");
    return /^[A-Z0-9_]{1,32}$/.test(code) ? code : "unknown";
  }
  return error instanceof Error ? error.name : "unknown";
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (origin && origin !== allowedOrigin) {
    return Response.json({ error: "Origin not allowed." }, { status: 403, headers: corsHeaders });
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });

  try {
    const authorization = req.headers.get("Authorization");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const fromEmail = Deno.env.get("GROnote_FROM_EMAIL");

    if (!authorization || !supabaseUrl || !anonKey) {
      return Response.json({ error: "Authenticated account details are unavailable." }, { status: 401, headers: corsHeaders });
    }
    if (!resendKey || !fromEmail) {
      console.error("Welcome email configuration missing: RESEND_API_KEY or GROnote_FROM_EMAIL");
      return Response.json({ error: "Welcome email sending is not fully configured." }, { status: 503, headers: corsHeaders });
    }

    // Resolve the recipient and username from the authenticated Supabase account,
    // never from client-supplied email or password fields.
    const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: authorization },
      redirect: "error",
      signal: AbortSignal.timeout(SUPABASE_AUTH_FETCH_TIMEOUT_MS),
    });
    if (!userResponse.ok) {
      return Response.json({ error: "Could not verify the new GROnote account." }, { status: 401, headers: corsHeaders });
    }
    const user = await readJsonResponseLimited(userResponse, 262_144);
    const email = typeof user.email === "string" ? user.email : "";
    const username = typeof user.user_metadata?.username === "string" ? user.user_metadata.username.trim() : "";
    if (!email || !username) {
      return Response.json({ error: "The account is missing its email address or username." }, { status: 400, headers: corsHeaders });
    }

    // Limit repeated welcome-email requests per authenticated account.
    // Resend's stable idempotency key below additionally prevents duplicate
    // deliveries when the same request is retried within its 24-hour window.
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceKey) {
      console.error("Welcome email rate limiting is not configured: SUPABASE_SERVICE_ROLE_KEY missing");
      return Response.json({ error: "Welcome email sending is temporarily unavailable." }, { status: 503, headers: corsHeaders });
    }
    const adminClient = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    // A signed access token can remain valid until exp after sign-out. Require
    // its session row to remain active before sending account email.
    const bearerToken = authorization.replace(/^Bearer\s+/i, "").trim();
    const tokenClaims = (() => {
      try {
        const segment = bearerToken.split(".")[1];
        const encoded = segment.replace(/-/g, "+").replace(/_/g, "/");
        return JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")));
      } catch { return null; }
    })();
    const sessionId = typeof tokenClaims?.session_id === "string" ? tokenClaims.session_id : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
      return Response.json({ error: "Your session has expired. Please sign in again." }, { status: 401, headers: corsHeaders });
    }
    const { data: activeSession, error: sessionCheckError } = await adminClient.rpc("gronote_admin_session_is_active", {
      p_user_id: user.id,
      p_session_id: sessionId
    });
    if (sessionCheckError) {
      console.error("Welcome email active-session check failed. Error code:", safeErrorCode(sessionCheckError));
      return Response.json({ error: "Welcome email sending is temporarily unavailable." }, { status: 503, headers: corsHeaders });
    }
    if (activeSession !== true) {
      return Response.json({ error: "Your session has expired. Please sign in again." }, { status: 401, headers: corsHeaders });
    }
    // Limit account creation bursts from one network using only the IP
    // injected by Supabase's Cloudflare edge, never forwarded-IP headers.
    const trustedIp = req.headers.get("cf-connecting-ip")?.trim();
    const ip = trustedIp && trustedIp.length <= 64 ? trustedIp : "unknown";
    const { data: ipAllowed, error: ipRateError } = await adminClient.rpc("consume_edge_rate_limit", {
      p_key: "welcome-email-ip:" + ip,
      p_max_attempts: 20,
      p_window_seconds: 3600,
    });
    if (ipRateError) {
      console.error("Welcome email IP rate-limit check failed. Error code:", safeErrorCode(ipRateError));
      return Response.json({ error: "Welcome email sending is temporarily unavailable." }, { status: 503, headers: corsHeaders });
    }
    if (ipAllowed !== true) {
      return Response.json({ error: "Too many welcome emails have been requested from this network. Please try again later." }, { status: 429, headers: corsHeaders });
    }

    const { data: allowed, error: rateError } = await adminClient.rpc("consume_edge_rate_limit", {
      p_key: "welcome-email-user:" + user.id,
      p_max_attempts: 2,
      p_window_seconds: 3600,
    });
    if (rateError) {
      console.error("Welcome email rate-limit check failed. Error code:", safeErrorCode(rateError));
      return Response.json({ error: "Welcome email sending is temporarily unavailable." }, { status: 503, headers: corsHeaders });
    }
    if (allowed !== true) {
      return Response.json({ error: "A welcome email has already been requested recently. Please try again later." }, { status: 429, headers: corsHeaders });
    }

    // Keep a durable one-time account claim; Resend idempotency keys expire.
    // A token-scoped lease permits recovery without letting stale attempts release
    // a newer invocation's claim.
    const claimToken = crypto.randomUUID();
    const { data: deliveryClaimed, error: deliveryClaimError } = await adminClient.rpc("claim_welcome_email_delivery", {
      p_user_id: user.id,
      p_claim_token: claimToken,
    });
    if (deliveryClaimError) {
      console.error("Welcome email delivery claim failed. Error code:", safeErrorCode(deliveryClaimError));
      return Response.json({ error: "Welcome email sending is temporarily unavailable." }, { status: 503, headers: corsHeaders });
    }
    if (deliveryClaimed !== true) {
      return Response.json({ ok: true, already_sent: true }, { headers: corsHeaders });
    }

    const safeUsername = escapeHtml(username);
    const signInUrl = "https://gronote.pages.dev/";
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(RESEND_FETCH_TIMEOUT_MS),
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json", "Idempotency-Key": `welcome-email/${user.id}` },
      body: JSON.stringify({
        from: `GROnote <${fromEmail}>`,
        to: [email],
        subject: "Welcome to GROnote – your account is ready",
        html: `<!doctype html><html><body style="margin:0;padding:30px 15px;background:#F7F6F0;font-family:Arial,Helvetica,sans-serif;color:#294b34"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#FFFEF9;border-radius:16px;padding:38px 28px"><tr><td align="center" style="padding-bottom:28px"><img src="https://gronote.pages.dev/GROnote%20Leaf%20Stamp%20Logo.png" alt="GROnote" width="220" style="display:block;width:220px;max-width:100%;height:auto;border:0"></td></tr><tr><td align="center"><h1 style="margin:0 0 18px;color:#294b34;font-size:26px">Welcome to GROnote, ${safeUsername}!</h1><p style="margin:0 0 16px;font-size:16px;line-height:1.65">Your account is ready. We're delighted to have you growing with us.</p><p style="margin:0 0 28px;font-size:16px;line-height:1.65">Your username is <strong>${safeUsername}</strong>. You can use your email address or username details when managing your GROnote profile. For your security, your password is never included in emails.</p><a href="${signInUrl}" style="display:inline-block;padding:14px 30px;background:#294b34;color:#fff;text-decoration:none;border-radius:10px;font-size:16px;font-weight:600">Open GROnote</a></td></tr><tr><td align="center" style="padding-top:30px"><p style="margin:0 0 8px;font-size:15px;font-weight:600">Happy growing!</p><p style="margin:0;color:#657365;font-size:13px">The GROnote team</p></td></tr></table><p style="margin:22px 10px 0;color:#7b8178;font-size:12px;line-height:1.5;text-align:center">If you did not create this GROnote account, please contact our support team.</p></td></tr></table></body></html>`,
        text: `Welcome to GROnote, ${username}! Your account is ready. Your username is ${username}. For your security, your password is never included in emails. Sign in at ${signInUrl} Happy growing! The GROnote team.`,
      }),
    });

    if (!response.ok) {
      const { error: releaseError } = await adminClient
        .from("welcome_email_deliveries")
        .delete()
        .eq("user_id", user.id)
        .eq("claim_token", claimToken);
      if (releaseError) {\n        console.error("Welcome email delivery claim release failed. Error code:", safeErrorCode(releaseError));\n      }
      console.error("Resend welcome email failed. HTTP status:", response.status);
      return Response.json({ error: "The welcome email could not be sent." }, { status: 502, headers: corsHeaders });
    }
    const { error: sentMarkerError } = await adminClient
      .from("welcome_email_deliveries")
      .update({ sent_at: new Date().toISOString(), claimed_at: null, claim_token: null })
      .eq("user_id", user.id)
      .eq("claim_token", claimToken);
    if (sentMarkerError) {
      console.error("Welcome email sent marker update failed. Error code:", safeErrorCode(sentMarkerError));
      return Response.json({ error: "Welcome email delivery could not be confirmed." }, { status: 503, headers: corsHeaders });
    }
    return Response.json({ ok: true }, { headers: corsHeaders });
  } catch (error) {
    console.error("Welcome email handler failed. Error code/type:", safeErrorCode(error));
    return Response.json({ error: "Unable to send the welcome email." }, { status: 500, headers: corsHeaders });
  }
});