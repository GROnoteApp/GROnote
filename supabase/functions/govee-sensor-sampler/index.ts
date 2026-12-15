import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
import { readJsonResponseLimited } from "../_shared/upstream-json.js";
import { isCronBearerAuthorized } from "../_shared/cron-auth.js";

const GOVEE_FETCH_TIMEOUT_MS = 15_000;
// Match the Govee API device identifier returned by the device-list endpoint.
// It is not the six-byte Bluetooth MAC originally supplied for the sensor.
const DEVICE_ID = "6B:42:C5:85:C5:C6:69:73";
const jsonNoStore = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "Pragma": "no-cache",
  },
});

Deno.serve(async (req: Request) => {
  // This endpoint is scheduled server-to-server only. Never expose a user-session
  // path to the service-role sampler or accept browser-originated requests.
  if (req.headers.has("Origin")) return jsonNoStore({ error: "Forbidden" }, 403);
  if (req.method !== "POST") return jsonNoStore({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const cronSecret = Deno.env.get("GOVEE_SAMPLER_CRON_SECRET");
  const apiKey = Deno.env.get("GOVEE_API_KEY");
  if (!url || !serviceKey || !cronSecret || cronSecret.length < 32 || !apiKey) {
    return jsonNoStore({ error: "Server configuration is incomplete" }, 500);
  }

  // Gateway JWT verification is disabled; this dedicated cron secret is the
  // only accepted request credential. The service-role key is never accepted.
  if (!(await isCronBearerAuthorized(req, cronSecret))) {
    return jsonNoStore({ error: "Unauthorized" }, 401);
  }

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const headers = { "Govee-API-Key": apiKey, "Content-Type": "application/json" };

  try {
    const devicesResponse = await fetch("https://openapi.api.govee.com/router/api/v1/user/devices", { headers, redirect: "error", signal: AbortSignal.timeout(GOVEE_FETCH_TIMEOUT_MS) });
    const devicesResult = await readJsonResponseLimited(devicesResponse, 1_048_576);
    if (!devicesResponse.ok) {
      console.error("Govee device lookup failed with upstream status:", devicesResponse.status);
      return jsonNoStore({ error: "Govee device lookup failed" }, 502);
    }

    const devices = Array.isArray(devicesResult?.data) ? devicesResult.data : [];
    // Scheduled sampling must use the same fixed sensor identity as live reads.
    // Never substitute a different H5179 when the configured device is missing.
    const device = devices.find((item: any) =>
      String(item.sku || "").toUpperCase() === "H5179" &&
      String(item.device || "").toUpperCase() === DEVICE_ID
    );
    if (!device?.sku || !device?.device) return jsonNoStore({ error: "H5179 not found in Govee account" }, 404);

    const stateResponse = await fetch("https://openapi.api.govee.com/router/api/v1/device/state", {
      method: "POST", headers,
      redirect: "error",
      signal: AbortSignal.timeout(GOVEE_FETCH_TIMEOUT_MS),
      body: JSON.stringify({ requestId: crypto.randomUUID(), payload: { sku: device.sku, device: device.device } })
    });
    const stateResult = await readJsonResponseLimited(stateResponse, 1_048_576);
    if (!stateResponse.ok) {
      console.error("Govee state request failed with upstream status:", stateResponse.status);
      return jsonNoStore({ error: "Govee state request failed" }, 502);
    }

    const capabilities = stateResult?.payload?.capabilities || stateResult?.data?.capabilities || [];
    const value = (instance: string) => {
      const raw = capabilities.find((c: any) => c.instance === instance)?.state?.value;
      return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    };
    const tempF = value("sensorTemperature");
    const temperature = tempF === null ? null : Number(((tempF - 32) * 5 / 9).toFixed(2));
    const humidity = value("sensorHumidity");
    if (humidity !== null && (humidity < 0 || humidity > 100)) {
      return jsonNoStore({ error: "Invalid humidity reading returned" }, 502);
    }
    if (temperature === null && humidity === null) return jsonNoStore({ error: "No sensor readings returned" }, 502);

    const { error: insertError } = await supabase.from("govee_sensor_readings").insert({
      device_id: String(device.device), recorded_at: new Date().toISOString(), temperature, humidity
    });
    if (insertError) {
      console.error("Govee sampler insert failed with database code:", insertError.code || "unknown");
      return jsonNoStore({ error: "Sensor readings could not be stored" }, 500);
    }

    const cutoff = new Date(Date.now() - 56 * 86400000).toISOString();
    // Prune at most 500 expired rows per invocation; later scheduled runs continue cleanup.
    const { error: cleanupError } = await supabase.rpc("cleanup_govee_sensor_readings", {
      p_cutoff: cutoff,
      p_batch_size: 500,
    });
    if (cleanupError) {
      console.error("Govee sampler retention cleanup failed with database code:", cleanupError.code || "unknown");
      return jsonNoStore({ error: "Sensor reading retention cleanup failed" }, 500);
    }

    return jsonNoStore({ ok: true, recordedAt: new Date().toISOString(), temperature, humidity, retainedDays: 56 });
  } catch (error) {
    console.error("Govee sampler failed:", error instanceof Error ? error.name : "unknown error");
    return jsonNoStore({ error: "Unexpected sampler error" }, 500);
  }
});