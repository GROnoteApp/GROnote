import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const RESEND_FETCH_TIMEOUT_MS = 15_000;
const allowedOrigin = "https://gronote.pages.dev";
const corsHeadersFor = (origin: string | null) => ({
  ...(origin === allowedOrigin ? { "Access-Control-Allow-Origin": allowedOrigin, "Vary": "Origin" } : {}),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  "Pragma": "no-cache",
});

const allowedImageTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
const maxScreenshotBytes = 5 * 1024 * 1024;

function safeErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String((error as { code?: unknown }).code || "");
    return /^[A-Z0-9_]{1,32}$/.test(code) ? code : "unknown";
  }
  return error instanceof Error ? error.name : "unknown";
}

Deno.serve(async (req: Request) => {
  const requestOrigin = req.headers.get("origin");
  const corsHeaders = corsHeadersFor(requestOrigin);
  if (requestOrigin && requestOrigin !== allowedOrigin) return Response.json({ error: "Origin not allowed" }, { status: 403, headers: corsHeaders });
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    if (!supabaseUrl || !anonKey || !token) {
      return Response.json({ error: "Please sign in before sending feedback." }, { status: 401, headers: corsHeaders });
    }
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceKey) return Response.json({ error: "Feedback service is temporarily unavailable." }, { status: 503, headers: corsHeaders });
    const authClient = createClient(supabaseUrl, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user) {
      return Response.json({ error: "Your session has expired. Please sign in again." }, { status: 401, headers: corsHeaders });
    }
    const adminClient = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    // A signed access token can remain valid until exp after sign-out. Require
    // its session row to remain active before accepting a feedback side effect.
    const tokenClaims = (() => {
      try {
        const segment = token.split(".")[1];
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
      console.error("Feedback active-session check failed. Error code:", safeErrorCode(sessionCheckError));
      return Response.json({ error: "Feedback service is temporarily unavailable." }, { status: 503, headers: corsHeaders });
    }
    if (activeSession !== true) {
      return Response.json({ error: "Your session has expired. Please sign in again." }, { status: 401, headers: corsHeaders });
    }
    // Use only the client IP injected by Supabase's Cloudflare edge. Never trust
    // caller-controlled forwarded-IP headers when selecting a rate-limit bucket.
    const trustedIp = req.headers.get("cf-connecting-ip")?.trim();
    const ip = trustedIp && trustedIp.length <= 64 ? trustedIp : "unknown";
    const { data: ipAllowed, error: ipRateError } = await adminClient.rpc("consume_edge_rate_limit", {
      p_key: "feedback-ip:" + ip, p_max_attempts: 30, p_window_seconds: 900
    });
    if (ipRateError) {
      console.error("Feedback IP rate-limit check failed. Error code:", safeErrorCode(ipRateError));
      return Response.json({ error: "Feedback service is temporarily unavailable." }, { status: 503, headers: corsHeaders });
    }
    if (ipAllowed !== true) return Response.json({ error: "Too many feedback submissions from this network. Please try again later." }, { status: 429, headers: corsHeaders });

    const { data: allowed, error: rateError } = await adminClient.rpc("consume_edge_rate_limit", {
      p_key: "feedback-user:" + user.id, p_max_attempts: 5, p_window_seconds: 3600
    });
    if (rateError) {
      console.error("Feedback rate-limit check failed. Error code:", safeErrorCode(rateError));
      return Response.json({ error: "Feedback service is temporarily unavailable." }, { status: 503, headers: corsHeaders });
    }
    if (allowed !== true) return Response.json({ error: "You have reached the feedback limit. Please try again later." }, { status: 429, headers: corsHeaders });
    const contentLengthHeader = req.headers.get("content-length");
    const maxRequestBytes = 7340032;
    if (contentLengthHeader && (!/^\d+$/.test(contentLengthHeader) || Number(contentLengthHeader) > maxRequestBytes)) {
      return Response.json({ error: "Request is too large" }, { status: 413, headers: corsHeaders });
    }
    const requestReader = req.body?.getReader();
    const requestChunks: Uint8Array[] = [];
    let requestBytes = 0;
    if (requestReader) {
      while (true) {
        const { done, value } = await requestReader.read();
        if (done) break;
        requestBytes += value.byteLength;
        if (requestBytes > maxRequestBytes) {
          await requestReader.cancel();
          return Response.json({ error: "Request is too large" }, { status: 413, headers: corsHeaders });
        }
        requestChunks.push(value);
      }
    }
    const requestBody = new Uint8Array(requestBytes);
    let requestOffset = 0;
    for (const chunk of requestChunks) {
      requestBody.set(chunk, requestOffset);
      requestOffset += chunk.byteLength;
    }
    let rawBody: string;
    try {
      rawBody = new TextDecoder("utf-8", { fatal: true }).decode(requestBody);
    } catch {
      return Response.json({ error: "Invalid request encoding" }, { status: 400, headers: corsHeaders });
    }
    let body: any;
    try { body = JSON.parse(rawBody); }
    catch { return Response.json({ error: "Invalid request" }, { status: 400, headers: corsHeaders }); }
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    if (body?.website) return Response.json({ ok: true }, { headers: corsHeaders }); // honeypot
    if (!message || message.length > 5000) {
      return Response.json({ error: "Please enter a message of up to 5,000 characters." }, { status: 400, headers: corsHeaders });
    }

    const attachments: Array<{ filename: string; content: string }> = [];
    if (body?.screenshot != null) {
      const screenshot = body.screenshot;
      const contentType = typeof screenshot?.contentType === "string" ? screenshot.contentType : "";
      const content = typeof screenshot?.content === "string" ? screenshot.content : "";
      const rawFilename = typeof screenshot?.filename === "string" ? screenshot.filename : "gronote-screenshot";
      const filename = rawFilename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "gronote-screenshot";

      if (!allowedImageTypes.has(contentType) || !content || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) {
        return Response.json({ error: "Please attach a valid PNG, JPG or WebP screenshot." }, { status: 400, headers: corsHeaders });
      }
      let decodedBytes = 0;
      let decoded = "";
      try {
        decoded = atob(content);
        decodedBytes = decoded.length;
      } catch {
        return Response.json({ error: "The screenshot file could not be read. Please try attaching it again." }, { status: 400, headers: corsHeaders });
      }
      if (decodedBytes > maxScreenshotBytes) {
        return Response.json({ error: "The screenshot must be 5 MB or smaller." }, { status: 400, headers: corsHeaders });
      }
      const signature = Array.from(decoded.slice(0, 12)).map(char => char.charCodeAt(0));
      const validSignature =
        (contentType === "image/png" && signature.slice(0, 8).join(",") === "137,80,78,71,13,10,26,10") ||
        (contentType === "image/jpeg" && signature[0] === 255 && signature[1] === 216 && signature[2] === 255) ||
        (contentType === "image/webp" && signature.slice(0, 4).join(",") === "82,73,70,70" && signature.slice(8, 12).join(",") === "87,69,66,80");
      if (!validSignature) return Response.json({ error: "The screenshot content does not match its image type." }, { status: 400, headers: corsHeaders });

      const extension = contentType === "image/jpeg" ? ".jpg" : contentType === "image/webp" ? ".webp" : ".png";
      const safeFilename = /\.(png|jpe?g|webp)$/i.test(filename) ? filename : filename + extension;
      attachments.push({ filename: safeFilename, content });
    }

    const apiKey = Deno.env.get("RESEND_API_KEY");
    if (!apiKey) {
      console.error("RESEND_API_KEY is not configured");
      return Response.json({ error: "Feedback email is not configured yet. Please try again later." }, { status: 503, headers: corsHeaders });
    }

    const emailPayload: Record<string, unknown> = {
      from: "GROnote Feedback <feedback@mail.gronote.co.uk>",
      to: ["markriches.mail@gmail.com"],
      subject: "GROnote app feedback",
      text: message,
    };
    if (attachments.length) emailPayload.attachments = attachments;

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(RESEND_FETCH_TIMEOUT_MS),
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(emailPayload),
    });
    if (!response.ok) {
      console.error("Resend feedback request failed. HTTP status:", response.status);
      return Response.json({ error: "Your feedback could not be sent. Please try again shortly." }, { status: 502, headers: corsHeaders });
    }
    return Response.json({ ok: true }, { headers: corsHeaders });
  } catch (error) {
    console.error("Feedback handler failed. Error code/type:", safeErrorCode(error));
    return Response.json({ error: "Unable to send feedback right now. Please try again." }, { status: 500, headers: corsHeaders });
  }
});