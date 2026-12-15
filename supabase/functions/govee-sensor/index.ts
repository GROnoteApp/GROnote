import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
import { readJsonResponseLimited } from "../_shared/upstream-json.js";

const GOVEE_FETCH_TIMEOUT_MS = 15_000;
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

// Govee API device identifier confirmed by the successful H5179 state lookup.
// This differs from the six-byte Bluetooth MAC originally supplied for the sensor.
const DEVICE_ID = "6B:42:C5:85:C5:C6:69:73";
const ALLOWED_EMAIL = "markriches.mail@gmail.com";

Deno.serve(async (req: Request) => {
  const requestOrigin = req.headers.get("origin");
  const corsHeaders = corsHeadersFor(requestOrigin);
  if (requestOrigin && requestOrigin !== allowedOrigin) {
    return new Response("Forbidden", { status: 403, headers: corsHeaders });
  }
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: corsHeaders });
  }

  const respond = (body: unknown, status = 200, extraHeaders: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json", ...extraHeaders },
    });

  try {
    // Enforce account ownership on the server, not just in the browser UI.
    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!authorization.startsWith("Bearer ") || !supabaseUrl || !serviceRoleKey) {
      return respond({ error: "Unauthorized" }, 401);
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) return respond({ error: "Unauthorized" }, 401);
    // The Auth API verifies the JWT; require its AAL2 claim whenever this account
    // has a verified authenticator, even though this function uses service_role.
    const tokenClaims = (() => {
      try {
        const segment = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
        return JSON.parse(atob(segment));
      } catch { return null; }
    })();
    const { data: mfaRequired, error: mfaLookupError } = await supabase.rpc("gronote_user_has_verified_mfa", { p_user_id: user.id });
    if (mfaLookupError) return respond({ error: "Sensor security check is temporarily unavailable" }, 503);
    if (mfaRequired === true && tokenClaims?.aal !== "aal2") {
      return respond({ error: "Complete authenticator verification before accessing sensor readings." }, 403);
    }

    // A signed access token can remain valid until exp after sign-out.
    // Require its session row to remain active before querying the private sensor.
    const sessionId = typeof tokenClaims?.session_id === "string" ? tokenClaims.session_id : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
      return respond({ error: "Your session has expired. Please sign in again." }, 401);
    }
    const { data: activeSession, error: sessionCheckError } = await supabase.rpc("gronote_admin_session_is_active", {
      p_user_id: user.id,
      p_session_id: sessionId
    });
    if (sessionCheckError) {
      console.error("Govee active-session check failed. Error code:", safeErrorCode(sessionCheckError));
      return respond({ error: "Sensor security check is temporarily unavailable" }, 503);
    }
    if (activeSession !== true) {
      return respond({ error: "Your session has expired. Please sign in again." }, 401);
    }
    if ((user.email || "").trim().toLowerCase() !== ALLOWED_EMAIL) {
      return respond({ error: "Govee readings are only available to the sensor owner account." }, 403);
    }

    // Bound calls to the external Govee API per authenticated owner account.
    // The key is derived only from the verified user ID, never caller-supplied data.
    const { data: sensorRateAllowed, error: sensorRateError } = await supabase.rpc("consume_edge_rate_limit", {
      p_key: `govee-sensor:user:${user.id}`,
      p_max_attempts: 10,
      p_window_seconds: 60,
    });
    if (sensorRateError) {
      console.error("Govee sensor rate-limit check failed. Error code:", safeErrorCode(sensorRateError));
      return respond({ error: "Sensor security check is temporarily unavailable" }, 503);
    }
    if (sensorRateAllowed !== true) {
      return respond(
        { error: "Too many sensor requests. Please wait before trying again." },
        429,
        { "Retry-After": "60" },
      );
    }

    const apiKey = Deno.env.get("GOVEE_API_KEY");
    if (!apiKey) {
      return respond({ error: "GOVEE_API_KEY is not configured in Supabase." }, 500);
    }

    const headers = {
      "Govee-API-Key": apiKey,
      "Content-Type": "application/json",
    };

    // Find the device and its exact Govee SKU.
    const devicesResponse = await fetch(
      "https://openapi.api.govee.com/router/api/v1/user/devices",
      { headers, redirect: "error", signal: AbortSignal.timeout(GOVEE_FETCH_TIMEOUT_MS) },
    );

    const devicesResult = await readJsonResponseLimited(devicesResponse, 1_048_576);

    if (!devicesResponse.ok) {
      return respond({
        error: "Govee could not list your devices.",
      }, devicesResponse.status);
    }

    const devices = devicesResult?.data;
    // Bind live readings to the configured sensor identity. Do not silently
    // fall back to another H5179 if the expected device is absent.
    const device = Array.isArray(devices)
      ? devices.find((item: any) =>
          String(item.sku || "").toUpperCase() === "H5179" &&
          String(item.device || "").toUpperCase() === DEVICE_ID
        )
      : null;

    if (!device?.sku) {
      return respond({
        error: "The H5179 was not found in your Govee account. Check that it is online and linked to the API key.",
      }, 404);
    }

    // Request the latest sensor readings.
    const stateResponse = await fetch(
      "https://openapi.api.govee.com/router/api/v1/device/state",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(GOVEE_FETCH_TIMEOUT_MS),
        headers,
        body: JSON.stringify({
          requestId: crypto.randomUUID(),
          payload: {
            sku: device.sku,
            device: device.device,
          },
        }),
      },
    );

    const stateResult = await readJsonResponseLimited(stateResponse, 1_048_576);

    if (!stateResponse.ok) {
      return respond({
        error: "Govee could not return the sensor readings.",
      }, stateResponse.status);
    }

    const capabilities = stateResult?.payload?.capabilities || stateResult?.data?.capabilities || [];

    const findReading = (instance: string) => {
      const capability = capabilities.find(
        (item: any) => item.instance === instance,
      );
      const value = capability?.state?.value;
      return typeof value === "number" && Number.isFinite(value) ? value : null;
    };

    const temperatureF = findReading("sensorTemperature");
    const temperature = temperatureF === null
      ? null
      : Number(((temperatureF - 32) * 5 / 9).toFixed(1));
    const humidity = findReading("sensorHumidity");

    if (humidity !== null && (humidity < 0 || humidity > 100)) {
      return respond({ error: "Govee returned an invalid humidity reading." }, 502);
    }

    if (temperature === null && humidity === null) {
      return respond({
        error: "Govee responded, but no temperature or humidity readings were found.",
      }, 502);
    }

    return respond({
      temperature,
      humidity,
      unit: "°C",
      deviceName: device.deviceName || "Govee H5179",
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Govee sensor handler failed. Error code/type:", safeErrorCode(error));
    return respond({ error: "Unexpected error connecting to Govee." }, 500);
  }
});
