// Scheduled weekly outdoor weather journal summaries.
import { readJsonResponseLimited } from "../_shared/upstream-json.js";
import { isCronBearerAuthorized } from "../_shared/cron-auth.js";
// Deploy with: supabase functions deploy weekly-outdoor-weather --no-verify-jwt
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const WEATHER_FETCH_TIMEOUT_MS = 10_000;
const MAX_WEEKLY_HOURLY_READINGS = 168;
const DATABASE_PAGE_SIZE = 500;
const MAX_LOCATION_ROWS = 5_000;
const MAX_PLANTS_PER_USER = 5_000;
const MAX_LOCATION_NAMES_PER_USER = 50;
const MAX_LOCATION_NAME_LENGTH = 100;
const MAX_WEEKLY_OUTDOOR_LOCATIONS = 1_000;

function isoWeekKey(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return d.getUTCFullYear() + "-W" + String(week).padStart(2, "0");
}
function dateOnly(d: Date): string { return d.toISOString().slice(0, 10); }
function slug(value: string): string { return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }

function isValidOutdoorLocationName(name: unknown, types: any, coords: any): name is string {
  return typeof name === "string" && name.length > 0 && name.length <= MAX_LOCATION_NAME_LENGTH &&
    types[name] === "outdoor" &&
    typeof coords[name]?.latitude === "number" &&
    typeof coords[name]?.longitude === "number";
}

function safeErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String((error as { code?: unknown }).code || "");
    return /^[A-Z0-9_]{1,32}$/.test(code) ? code : "unknown";
  }
  return error instanceof Error ? error.name : "unknown";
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
  // This is a server-to-server scheduled endpoint, never a browser endpoint.
  // Reject browser-originated requests and do not advertise permissive CORS.
  if (req.headers.has("Origin")) {
    return jsonNoStore({ error: "Forbidden" }, 403);
  }
  if (req.method !== "POST") return jsonNoStore({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const cronSecret = Deno.env.get("FLORA_CRON_SECRET");
  if (!url || !serviceKey || !cronSecret || cronSecret.length < 32) {
    return jsonNoStore({ error: "Server configuration is incomplete" }, 500);
  }

  // The gateway JWT check stays disabled because pg_cron authenticates with
  // this dedicated secret, not a user JWT or the database service-role key.
  if (!(await isCronBearerAuthorized(req, cronSecret))) {
    return jsonNoStore({ error: "Unauthorized" }, 401);
  }

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  // The run on Monday summarises the previous, fully completed Monday-Sunday week.
  const today = new Date();
  const thisMonday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const day = thisMonday.getUTCDay() || 7;
  thisMonday.setUTCDate(thisMonday.getUTCDate() - day + 1);
  const weekStart = new Date(thisMonday); weekStart.setUTCDate(weekStart.getUTCDate() - 7);
  const weekEnd = new Date(thisMonday); weekEnd.setUTCDate(weekEnd.getUTCDate() - 1);
  const startDate = dateOnly(weekStart);
  const endDate = dateOnly(weekEnd);
  const weekKey = isoWeekKey(weekStart);

  // Page through the global location table in small, explicit batches. A
  // hard ceiling prevents a growing account population from creating an
  // unbounded service-role query or an unexpectedly long cron invocation.
  const locationRows: any[] = [];
  for (let offset = 0; offset <= MAX_LOCATION_ROWS; offset += DATABASE_PAGE_SIZE) {
    const { data, error: locationsError } = await supabase
      .from("user_plant_locations").select("user_id, locations")
      .range(offset, offset + DATABASE_PAGE_SIZE - 1);
    if (locationsError) {
      console.error("Could not load outdoor locations for weekly weather summary. Error code:", safeErrorCode(locationsError));
      return jsonNoStore({ error: "The weekly weather summary could not be completed." }, 500);
    }
    if (!data?.length) break;
    locationRows.push(...data);
    // Fail before writing any journal rows rather than silently omitting users.
    if (locationRows.length > MAX_LOCATION_ROWS) {
      console.error("Weekly weather summary exceeded the configured location processing limit.");
      return jsonNoStore({ error: "The weekly weather summary exceeded its processing limit. No summaries were written." }, 503);
    }
    if (data.length < DATABASE_PAGE_SIZE) break;
  }

  // Bound total upstream fan-out across all accounts before any weather
  // requests or journal writes. Per-account caps alone still permit a large
  // global number of outbound calls in one scheduled invocation.
  let outdoorLocationCount = 0;
  for (const row of locationRows) {
    const settings = row.locations && !Array.isArray(row.locations) ? row.locations : {};
    const names: string[] = Array.isArray(settings.names) ? settings.names : [];
    if (names.length > MAX_LOCATION_NAMES_PER_USER) continue;
    const types = settings.types || {};
    const coords = settings.coordinates || {};
    for (const name of names) {
      if (!isValidOutdoorLocationName(name, types, coords)) continue;
      outdoorLocationCount++;
    }
  }
  if (outdoorLocationCount > MAX_WEEKLY_OUTDOOR_LOCATIONS) {
    console.error("Weekly weather summary exceeded the configured outbound location limit.");
    return jsonNoStore({ error: "The weekly weather summary exceeded its processing limit. No summaries were written." }, 503);
  }

  let locationsProcessed = 0, logsCreated = 0, skippedLocations = 0;
  const errors: string[] = [];

  for (const row of (locationRows || [])) {
    const settings = row.locations && !Array.isArray(row.locations) ? row.locations : {};
    const names: string[] = Array.isArray(settings.names) ? settings.names : [];
    // Bound user-controlled location metadata before filtering or making upstream calls.
    if (names.length > MAX_LOCATION_NAMES_PER_USER) {
      errors.push("A growing-location list exceeded the processing limit.");
      continue;
    }
    const types = settings.types || {};
    const coords = settings.coordinates || {};
    const postcodes = settings.postcodes || {};
    let hasOutdoorLocation = false;
    for (const name of names) {
      if (isValidOutdoorLocationName(name, types, coords)) {
        hasOutdoorLocation = true;
        break;
      }
    }
    if (!hasOutdoorLocation) continue;

    // Keep each owner's plant lookup bounded as well. If the owner exceeds
    // the ceiling, skip that owner completely instead of producing partial
    // location summaries from a truncated plant list.
    const userPlants: any[] = [];
    let plantsExceededLimit = false;
    for (let offset = 0; offset <= MAX_PLANTS_PER_USER; offset += DATABASE_PAGE_SIZE) {
      const { data, error: plantsError } = await supabase
        .from("plants").select("id, name, location").eq("user_id", row.user_id)
        .range(offset, offset + DATABASE_PAGE_SIZE - 1);
      if (plantsError) {
        console.error("Plant lookup failed during weekly weather summary. Error code:", safeErrorCode(plantsError));
        errors.push("A plant lookup failed.");
        plantsExceededLimit = true;
        break;
      }
      if (!data?.length) break;
      userPlants.push(...data);
      if (userPlants.length > MAX_PLANTS_PER_USER) {
        plantsExceededLimit = true;
        errors.push("A user's plant list exceeded the processing limit.");
        break;
      }
      if (data.length < DATABASE_PAGE_SIZE) break;
    }
    if (plantsExceededLimit) continue;

    // Index each owner's plants by their normalized growing location once.
    // This avoids rescanning the full plant list for every outdoor location.
    const plantsByLocation = new Map<string, any[]>();
    for (const plant of userPlants) {
      const plantLocation = (plant.location || "").trim();
      let locationPlants = plantsByLocation.get(plantLocation);
      if (!locationPlants) {
        locationPlants = [];
        plantsByLocation.set(plantLocation, locationPlants);
      }
      locationPlants.push(plant);
    }

    for (const location of names) {
      if (!isValidOutdoorLocationName(location, types, coords)) continue;
      const matchingPlants = plantsByLocation.get(location);
      if (!matchingPlants?.length) continue;
      const latitude = coords[location].latitude, longitude = coords[location].longitude;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
          latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        skippedLocations++;
        continue;
      }
      try {
        const api = new URL("https://archive-api.open-meteo.com/v1/archive");
        api.search = new URLSearchParams({
          latitude: String(latitude), longitude: String(longitude),
          start_date: startDate, end_date: endDate,
          hourly: "temperature_2m,relative_humidity_2m",
          temperature_unit: "celsius", timezone: "UTC"
        }).toString();
        const response = await fetch(api, { redirect: "error", signal: AbortSignal.timeout(WEATHER_FETCH_TIMEOUT_MS) });
        if (!response.ok) throw new Error("Weather API returned " + response.status);
        const weather = await readJsonResponseLimited(response, 1_048_576);
        const times: unknown = weather.hourly?.time;
        const rawTemps: unknown = weather.hourly?.temperature_2m;
        const rawHumidity: unknown = weather.hourly?.relative_humidity_2m;
        if (!Array.isArray(times) || !Array.isArray(rawTemps) || !Array.isArray(rawHumidity) ||
            times.length !== MAX_WEEKLY_HOURLY_READINGS ||
            rawTemps.length !== MAX_WEEKLY_HOURLY_READINGS ||
            rawHumidity.length !== MAX_WEEKLY_HOURLY_READINGS ||
            !times.every((value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value))) ||
            !rawTemps.every((value: unknown) => typeof value === "number" && Number.isFinite(value)) ||
            !rawHumidity.every((value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100)) {
          throw new Error("Incomplete or invalid hourly weather readings for " + startDate + " to " + endDate);
        }
        const temps = rawTemps as number[];
        const humidity = rawHumidity as number[];
        const summary = [
          "Weekly outdoor weather summary (" + startDate + " to " + endDate + ")",
          "Location: " + location + (postcodes[location] ? " (" + postcodes[location] + ")" : ""),
          "Temperature: high " + Math.max(...temps).toFixed(1) + "°C · low " + Math.min(...temps).toFixed(1) + "°C",
          "Humidity: high " + Math.max(...humidity).toFixed(0) + "% · low " + Math.min(...humidity).toFixed(0) + "%"
        ].join("\n");
        const records: any[] = [];
        for (const plant of matchingPlants) {
          records.push({
            id: "weather-week-" + weekKey + "-" + slug(location) + "-" + plant.id,
            plant_id: plant.id, user_id: row.user_id,
            date: new Date().toISOString(), type: "Weekly Weather Summary", text: summary, photos: []
          });
        }
        const { error: upsertError } = await supabase.from("plant_logs").upsert(records, { onConflict: "id" });
        if (upsertError) throw upsertError;
        logsCreated += records.length;
        locationsProcessed++;
      } catch (error) {
        console.error("Could not generate a weekly weather summary. Error code/type:", safeErrorCode(error));
        errors.push("A location could not be processed.");
        skippedLocations++;
      }
    }
  }

  return jsonNoStore({ ok: errors.length === 0, week: weekKey, period: { start: startDate, end: endDate }, locationsProcessed, logsCreated, skippedLocations, errors });
});
