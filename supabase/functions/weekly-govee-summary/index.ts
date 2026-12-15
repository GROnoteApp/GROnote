import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
import { isCronBearerAuthorized } from "../_shared/cron-auth.js";

const MAX_WEEKLY_GOVEE_READINGS = 2500;
const MAX_WEEKLY_GOVEE_PLANTS = 100;

function dateOnly(d: Date): string { return d.toISOString().slice(0, 10); }
function isoWeekKey(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return d.getUTCFullYear() + "-W" + String(Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7)).padStart(2, "0");
}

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
  if (req.headers.has("Origin")) return jsonNoStore({ error: "Forbidden" }, 403);
  if (req.method !== "POST") return jsonNoStore({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL"), serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const cronSecret = Deno.env.get("GOVEE_SUMMARY_CRON_SECRET");
  if (!url || !serviceKey || !cronSecret || cronSecret.length < 32) return jsonNoStore({ error: "Server configuration is incomplete" }, 500);
  // Gateway JWT verification is disabled; the dedicated cron secret is the only accepted request credential.
  // The service-role key is used only for privileged database access.
  if (!(await isCronBearerAuthorized(req, cronSecret))) return jsonNoStore({ error: "Unauthorized" }, 401);

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const now = new Date();
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const start = new Date(monday); start.setUTCDate(start.getUTCDate() - 7);
  const end = new Date(monday);
  const startIso = start.toISOString(), endIso = end.toISOString();
  const week = isoWeekKey(start);

  const { data: readings, error: readError } = await supabase.from("govee_sensor_readings")
    .select("recorded_at, temperature, humidity").eq("device_id", "6B:42:C5:85:C5:C6:69:73")
    .gte("recorded_at", startIso).lt("recorded_at", endIso)
    .order("recorded_at", { ascending: true }).limit(MAX_WEEKLY_GOVEE_READINGS + 1);
  if (readError) {
    console.error("Weekly Govee summary reading query failed with database code:", readError.code || "unknown");
    return jsonNoStore({ error: "The weekly sensor summary could not be generated" }, 500);
  }
  // Fetch one record beyond the supported weekly maximum so oversized weeks fail closed.
  // This also bounds all subsequent mapping and Math.min/Math.max operations.
  if ((readings || []).length > MAX_WEEKLY_GOVEE_READINGS) {
    console.error("Weekly Govee summary exceeded the configured reading limit.");
    return jsonNoStore({ error: "The weekly sensor summary exceeded its supported data limit" }, 500);
  }
  // Do not coerce nulls or strings into numeric readings (for example, Number(null) is zero).
  const temps = (readings || []).map((r: any) => r.temperature)
    .filter((value: unknown): value is number => typeof value === "number" && Number.isFinite(value));
  const humidities = (readings || []).map((r: any) => r.humidity)
    .filter((value: unknown): value is number => typeof value === "number" && Number.isFinite(value));
  const timestamps = (readings || []).map((r: any) => new Date(r.recorded_at).getTime()).filter(Number.isFinite);
  // Require at least 500 valid values for each sensor dimension, not merely 500 timestamps.
  const coverageOk = timestamps.length >= 500 && temps.length >= 500 && humidities.length >= 500 &&
    Math.min(...timestamps) <= start.getTime() + 30 * 60000 && Math.max(...timestamps) >= end.getTime() - 30 * 60000;
  if (!coverageOk) return jsonNoStore({ ok: false, week, readings: (readings || []).length, error: "Insufficient coverage for a reliable full-week summary; no logs were written." }, 200);

  // Weekly Govee journal entries are created only for the account that owns the physical sensor.
  const { data: plants, error: plantsError } = await supabase.from("plants")
    .select("id,user_id,name,location")
    .eq("user_id", "d794deda-cebc-4ae3-af49-554972256098")
    .ilike("location", "Grow Tent")
    .limit(MAX_WEEKLY_GOVEE_PLANTS + 1);
  if (plantsError) {
    console.error("Weekly Govee summary plant query failed with database code:", plantsError.code || "unknown");
    return jsonNoStore({ error: "The weekly sensor summary could not be generated" }, 500);
  }
  // Fetch one extra plant as an overflow sentinel. Do not partially write a
  // weekly summary if the designated account exceeds the supported batch size.
  if ((plants || []).length > MAX_WEEKLY_GOVEE_PLANTS) {
    console.error("Weekly Govee summary exceeded the configured plant limit.");
    return jsonNoStore({ error: "The weekly sensor summary exceeded its supported plant limit" }, 500);
  }
  const startDate = dateOnly(start), endDate = dateOnly(new Date(end.getTime() - 1));
  const text = [
    "Weekly Govee Grow Tent sensor summary (" + startDate + " to " + endDate + ")",
    "Temperature: high " + Math.max(...temps).toFixed(1) + "°C · low " + Math.min(...temps).toFixed(1) + "°C",
    "Humidity: high " + Math.max(...humidities).toFixed(0) + "% · low " + Math.min(...humidities).toFixed(0) + "%",
    "Based on " + readings!.length + " stored sensor readings."
  ].join("\n");
  const records = (plants || []).map((plant: any) => ({
    id: "govee-week-" + week + "-" + plant.id,
    plant_id: plant.id, user_id: plant.user_id, date: now.toISOString(),
    type: "Weekly Govee Sensor Summary", text, photos: []
  }));
  if (records.length) {
    const { error: upsertError } = await supabase.from("plant_logs").upsert(records, { onConflict: "id" });
    if (upsertError) {
      console.error("Weekly Govee summary journal upsert failed with database code:", upsertError.code || "unknown");
      return jsonNoStore({ error: "The weekly sensor summary could not be saved" }, 500);
    }
  }
  return jsonNoStore({ ok: true, week, period: { start: startDate, end: endDate }, readings: readings!.length, plantsLogged: records.length });
});