import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const DEVICE_MAC = "D4:13:68:66:A0:3A";
const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const cronSecret = Deno.env.get("GOVEE_SAMPLER_CRON_SECRET");
  const apiKey = Deno.env.get("GOVEE_API_KEY");
  if (!url || !serviceKey || !cronSecret || !apiKey) return Response.json({ error: "Server configuration is incomplete" }, { status: 500, headers: corsHeaders });

  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!auth.startsWith("Bearer ") || token.length < 20) return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  // Cron calls use a dedicated secret. All other calls must carry a verified user JWT.
  // The service-role key is never accepted as a request credential.
  const isCronCall = auth === `Bearer ${cronSecret}`;
  if (!isCronCall) {
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user || (user.email || "").trim().toLowerCase() !== "markriches.mail@gmail.com") {
      return Response.json({ error: "Govee sensor access is restricted to the sensor owner account." }, { status: 403, headers: corsHeaders });
    }
  }
  const headers = { "Govee-API-Key": apiKey, "Content-Type": "application/json" };

  try {
    const devicesResponse = await fetch("https://openapi.api.govee.com/router/api/v1/user/devices", { headers });
    const devicesResult = await devicesResponse.json();
    if (!devicesResponse.ok) return Response.json({ error: "Govee device lookup failed", status: devicesResponse.status, details: devicesResult }, { status: 502, headers: corsHeaders });

    const devices = Array.isArray(devicesResult?.data) ? devicesResult.data : [];
    const device = devices.find((item: any) =>
      String(item.sku || "").toUpperCase() === "H5179" &&
      String(item.device || "").toUpperCase() === DEVICE_MAC
    ) || devices.find((item: any) => String(item.sku || "").toUpperCase() === "H5179");
    if (!device?.sku || !device?.device) return Response.json({ error: "H5179 not found in Govee account" }, { status: 404, headers: corsHeaders });

    const stateResponse = await fetch("https://openapi.api.govee.com/router/api/v1/device/state", {
      method: "POST", headers,
      body: JSON.stringify({ requestId: crypto.randomUUID(), payload: { sku: device.sku, device: device.device } })
    });
    const stateResult = await stateResponse.json();
    if (!stateResponse.ok) return Response.json({ error: "Govee state request failed", status: stateResponse.status, details: stateResult }, { status: 502, headers: corsHeaders });

    const capabilities = stateResult?.payload?.capabilities || stateResult?.data?.capabilities || [];
    const value = (instance: string) => {
      const raw = capabilities.find((c: any) => c.instance === instance)?.state?.value;
      return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    };
    const tempF = value("sensorTemperature");
    const temperature = tempF === null ? null : Number(((tempF - 32) * 5 / 9).toFixed(2));
    const humidity = value("sensorHumidity");
    if (temperature === null && humidity === null) return Response.json({ error: "No sensor readings returned" }, { status: 502, headers: corsHeaders });

    const { error: insertError } = await supabase.from("govee_sensor_readings").insert({
      device_id: String(device.device), recorded_at: new Date().toISOString(), temperature, humidity
    });
    if (insertError) throw insertError;

    const cutoff = new Date(Date.now() - 56 * 86400000).toISOString();
    const { error: cleanupError } = await supabase.from("govee_sensor_readings").delete().lt("recorded_at", cutoff);
    if (cleanupError) throw cleanupError;

    return Response.json({ ok: true, recordedAt: new Date().toISOString(), temperature, humidity, retainedDays: 56 }, { headers: corsHeaders });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unexpected sampler error" }, { status: 500, headers: corsHeaders });
  }
});